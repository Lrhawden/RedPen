import { createOpenAI } from "@ai-sdk/openai";
import { createOpenAICompatible } from "@ai-sdk/openai-compatible";
import { APICallError, streamText, type ModelMessage } from "ai";
import type { ZodType } from "zod";
import { extractJson } from "./json-extract";
import { estimateCostCredits, geminiReasoningFor, reasoningEffortFor, responseCost, servedModelId } from "./models";
import { CALL_BACKOFF_MS, isTransientStatus } from "../jobs/retry-policy";
import { correctionMessages } from "./retry";
import type { ModelProfile } from "./profiles";
import { assertWithinBudget } from "../budget.server";

const GATEWAY = "https://ai.gateway.lovable.dev/v1";

export type Part = { type: "text"; text: string } | { type: "image"; base64: string; mime: string };

export interface CallModelArgs<T> {
  teacherId: string;
  jobId?: string | null;
  kind: string;
  role: string;
  model: string;
  system: string;
  parts: Part[];
  schema: ZodType<T>;
  maxTokens?: number;
  imageDetail?: "low";
  profile?: ModelProfile;
  signal?: AbortSignal;
}

/** Error that must stop the whole queue (credits, workspace policy, provider denial). */
export class AiBlockedError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];

function errStatus(e: unknown): number | undefined {
  if (APICallError.isInstance(e)) return e.statusCode;
  const c = (e as { cause?: unknown })?.cause;
  if (c && APICallError.isInstance(c)) return c.statusCode;
  return undefined;
}

function safeMessage(e: unknown): string {
  const s = errStatus(e);
  const base = e instanceof Error ? e.message : String(e);
  return (s ? `HTTP ${s}: ` : "") + base.slice(0, 300);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function oneCall(admin: Admin, args: CallModelArgs<unknown>, messages: ModelMessage[]): Promise<{ text: string; model: string }> {
  await assertWithinBudget(admin, args.teacherId, args.kind);
  const key = process.env["LOVABLE_API_KEY"];
  if (!key) throw new Error("AI is not configured");
  const isOpenAI = args.model.startsWith("openai/");
  const headers = { "Lovable-API-Key": key, "X-Lovable-AIG-SDK": "vercel-ai-sdk" };
  const model = isOpenAI
    ? createOpenAI({ baseURL: GATEWAY, apiKey: key, headers }).responses(args.model)
    : createOpenAICompatible({ name: "lovable", baseURL: GATEWAY, headers })(args.model);

  const started = Date.now();
  let streamError: unknown;
  let ok = false;
  let errorText: string | null = null;
  let served: string = args.model;
  let usage: { inputTokens?: number | undefined; outputTokens?: number | undefined; inputTokenDetails?: { cacheReadTokens?: number | undefined; cacheWriteTokens?: number | undefined }; raw?: unknown } = {};
  try {
    const result = streamText({
      model,
      ...(args.signal ? { abortSignal: args.signal } : {}),
      system: args.system,
      messages,
      maxRetries: 0,
      maxOutputTokens: args.maxTokens ?? 4000,
      onError: ({ error }) => {
        streamError = error;
      },
      providerOptions: isOpenAI
        ? { openai: { store: false, forceReasoning: true, reasoningEffort: reasoningEffortFor(args.kind, args.role, args.profile), reasoningSummary: "auto", include: ["reasoning.encrypted_content"] } }
        : { lovable: { temperature: 0, ...geminiReasoningFor(args.kind, args.profile) } },
      ...(isOpenAI ? {} : { temperature: 0 }),
    });
    let text: string;
    try {
      text = await result.text;
    } catch (e) {
      throw streamError ?? e;
    }
    if (streamError) throw streamError;
    args.signal?.throwIfAborted();
    try {
      usage = await result.usage;
    } catch {
      usage = {};
    }
    // Record the model that actually served the call, in case the gateway routed elsewhere.
    try {
      const id = (await result.response).modelId;
      if (id) served = servedModelId(args.model, id);
    } catch {
      /* keep requested */
    }
    ok = true;
    return { text, model: served };
  } catch (e) {
    errorText = safeMessage(e);
    throw e;
  } finally {
    // Usage logging only — never prompt or response content.
    const returnedCost = responseCost(usage.raw);
    const estimatedCredits = estimateCostCredits(served, usage.inputTokens, usage.outputTokens, usage.inputTokenDetails?.cacheReadTokens, usage.inputTokenDetails?.cacheWriteTokens);
    await admin.from("ai_calls").insert({
      teacher_id: args.teacherId,
      job_id: args.jobId ?? null,
      kind: args.kind,
      role: args.role,
      model: served,
      input_tokens: usage.inputTokens ?? null,
      output_tokens: usage.outputTokens ?? null,
      cache_read_tokens: usage.inputTokenDetails?.cacheReadTokens ?? null,
      cache_write_tokens: usage.inputTokenDetails?.cacheWriteTokens ?? null,
      cost_usd: returnedCost.usd,
      cost_credits: returnedCost.credits ?? estimatedCredits,
      cost_source: returnedCost.usd != null || returnedCost.credits != null ? "gateway" : estimatedCredits != null ? "catalogue_estimate" : null,
      latency_ms: Date.now() - started,
      ok,
      error: errorText,
    });
  }
}

async function callWithBackoff(admin: Admin, args: CallModelArgs<unknown>, messages: ModelMessage[]) {
  for (let attempt = 0; ; attempt++) {
    args.signal?.throwIfAborted();
    try {
      return await oneCall(admin, args, messages);
    } catch (e) {
      args.signal?.throwIfAborted();
      const status = errStatus(e);
      if (status === 402 || status === 403) throw new AiBlockedError(status, safeMessage(e));
      if (!isTransientStatus(status) || attempt >= CALL_BACKOFF_MS.length - 1) throw e;
      const delay = CALL_BACKOFF_MS[attempt];
      if (delay == null) throw e;
      await sleep(delay);
    }
  }
}

/** Shared AI helper: JSON output validated by zod, with one correction retry. Server only. */
export async function callModel<T>(args: CallModelArgs<T>): Promise<T> {
  return (await callModelMeta(args)).data;
}

/** As callModel, plus the model id that actually served the final answer. */
export async function callModelMeta<T>(args: CallModelArgs<T>): Promise<{ data: T; model: string }> {
  const { supabaseAdmin } = await import("@/integrations/supabase/client.server");
  const content = args.parts.map((p) =>
    p.type === "text"
      ? { type: "text" as const, text: p.text }
      : {
        type: "image" as const, image: p.base64, mediaType: p.mime,
        ...(args.imageDetail && args.model.startsWith("openai/") ? { providerOptions: { openai: { imageDetail: args.imageDetail } } } : {}),
      },
  );
  const messages: ModelMessage[] = [{ role: "user", content }];
  const a = args as CallModelArgs<unknown>;

  const firstRes = await callWithBackoff(supabaseAdmin, a, messages);
  args.signal?.throwIfAborted();
  const first = firstRes.text;
  let issues: string;
  try {
    const parsed = args.schema.safeParse(extractJson(first));
    if (parsed.success) return { data: parsed.data, model: firstRes.model };
    issues = parsed.error.issues.slice(0, 20).map((i) => `${i.path.join(".")}: ${i.message}`).join("\n");
  } catch (e) {
    issues = e instanceof Error ? e.message : "Invalid JSON";
  }
  // Paths/messages only — never content.
  console.warn(`[ai] ${args.kind}/${args.role}: output failed validation, asking once for a correction`);
  const retryMessages = correctionMessages(first, issues);
  const secondRes = await callWithBackoff(supabaseAdmin, a, retryMessages);
  const parsed = args.schema.safeParse(extractJson(secondRes.text));
  if (!parsed.success) throw new Error("The AI returned data in the wrong format twice");
  return { data: parsed.data, model: secondRes.model };
}
