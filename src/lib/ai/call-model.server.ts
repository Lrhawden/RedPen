import Anthropic from "@anthropic-ai/sdk";
import type { ZodType } from "zod";
import { extractJson } from "./json-extract";
import { estimateCostUsd, supportsRefusalFallback, type ReasoningEffort } from "./models";
import { DEFAULT_OUTPUT_TOKENS, doubledOutputTokens } from "./output-limits";
import { CALL_BACKOFF_MS, isTransientStatus } from "../jobs/retry-policy";
import { correctionMessages } from "./retry";
import { assertWithinBudget } from "../budget.server";
import { assertWithinPaid } from "../billing.server";

/** Thinking is always on and counts towards the output cap, so leave room for it above the answer itself. */
const THINKING_ROOM = 12_000;
/** If a safety classifier declines a request, let the API re-run it on the model Anthropic recommends. */
const FALLBACK_BETA = "server-side-fallback-2026-07-01";

/**
 * `cache` marks the end of a stretch that is identical across many requests (a paper's mark scheme,
 * say). Everything up to and including that block is then re-read at the cache rate. Put only
 * unchanging text before it: one differing character earlier in the request defeats it.
 * `true` keeps the entry for five minutes from its last use, which suits requests that follow one
 * another closely. "1h" keeps it for an hour and costs more to write (twice the input price, not a
 * quarter more): use it for what a whole class shares, because a class is marked in bursts as its
 * scripts finish being read, and a burst that starts six minutes after the last pays to write it again.
 * An hour-long part must come before any five-minute one.
 */
export type CacheFor = boolean | "1h";
export type Part = { type: "text"; text: string; cache?: CacheFor } | { type: "image"; base64: string; mime: "image/jpeg" | "image/png" | "image/gif" | "image/webp"; cache?: CacheFor };

const cacheControl = (cache: CacheFor | undefined) => (cache ? { cache_control: { type: "ephemeral" as const, ...(cache === "1h" ? { ttl: "1h" as const } : {}) } } : {});

export interface CallModelArgs<T> {
  teacherId: string;
  jobId?: string | null;
  kind: string;
  role: string;
  model: string;
  system: string;
  parts: Part[];
  schema: ZodType<T>;
  /** Room for the answer itself; thinking room is added on top. */
  maxTokens?: number;
  /** Reasoning effort; "low" unless the caller asks for more. */
  effort?: ReasoningEffort;
  signal?: AbortSignal;
}

/** Error that must stop the whole queue (bad key, billing, permission). */
export class AiBlockedError extends Error {
  constructor(public status: number, message: string) {
    super(message);
  }
}

/** The model answered, but not usably (declined, or cut off). Asking again unchanged would not help. */
export class AiOutputError extends Error {}

/** The reply hit its output cap before it finished. Worth one more try with more room, never a JSON correction. */
export class AiTruncatedError extends AiOutputError {}

type Admin = Awaited<typeof import("@/integrations/supabase/client.server")>["supabaseAdmin"];
type Messages = Anthropic.Beta.BetaMessageParam[];

let client: Anthropic | undefined;
function anthropic(): Anthropic {
  const apiKey = process.env["ANTHROPIC_API_KEY"];
  if (!apiKey) throw new Error("AI is not configured");
  // Retries are handled here, so the budget is re-checked before every request.
  return (client ??= new Anthropic({ apiKey, maxRetries: 0 }));
}

/** HTTP status of an API error; undefined for a network failure. */
function errStatus(e: unknown): number | undefined {
  return e instanceof Anthropic.APIError ? e.status : undefined;
}

function safeMessage(e: unknown): string {
  const s = errStatus(e);
  const base = e instanceof Error ? e.message : String(e);
  return (s ? `HTTP ${s}: ` : "") + base.slice(0, 300);
}

const sleep = (ms: number) => new Promise((r) => setTimeout(r, ms));

async function oneCall(admin: Admin, args: CallModelArgs<unknown>, messages: Messages): Promise<{ text: string; model: string }> {
  await assertWithinBudget(admin, args.teacherId, args.kind);
  // Pay per batch: a class never spends more on AI than was paid for it (no-op for papers and free accounts).
  await assertWithinPaid(admin, args.jobId);
  const api = anthropic();
  const fallback = supportsRefusalFallback(args.model);

  const started = Date.now();
  let ok = false;
  let errorText: string | null = null;
  let served: string = args.model;
  let usage: Anthropic.Beta.BetaUsage | undefined;
  try {
    const stream = api.beta.messages.stream(
      {
        model: args.model,
        max_tokens: (args.maxTokens ?? DEFAULT_OUTPUT_TOKENS) + THINKING_ROOM,
        system: args.system,
        messages,
        output_config: { effort: args.effort ?? "low" },
        ...(fallback ? { betas: [FALLBACK_BETA], fallbacks: "default" as const } : {}),
      },
      args.signal ? { signal: args.signal } : {},
    );
    const message = await stream.finalMessage();
    args.signal?.throwIfAborted();
    usage = message.usage;
    // Record the model that actually served the call: a refusal fallback answers from another model.
    served = message.model || args.model;
    if (message.stop_reason === "refusal") throw new AiOutputError("The AI declined this request");
    if (message.stop_reason === "max_tokens") throw new AiTruncatedError("The AI's reply was cut off before it finished");
    const text = message.content.flatMap((b) => (b.type === "text" ? [b.text] : [])).join("");
    ok = true;
    return { text, model: served };
  } catch (e) {
    errorText = safeMessage(e);
    throw e;
  } finally {
    // Usage logging only — never prompt or response content.
    const cacheRead = usage?.cache_read_input_tokens ?? 0;
    const cacheWrite = usage?.cache_creation_input_tokens ?? 0;
    const input = usage ? usage.input_tokens + cacheRead + cacheWrite : undefined;
    const cost = estimateCostUsd(served, input, usage?.output_tokens, cacheRead, cacheWrite, usage?.cache_creation?.ephemeral_1h_input_tokens ?? 0);
    await admin.from("ai_calls").insert({
      teacher_id: args.teacherId,
      job_id: args.jobId ?? null,
      kind: args.kind,
      role: args.role,
      model: served,
      input_tokens: input ?? null,
      output_tokens: usage?.output_tokens ?? null,
      cache_read_tokens: usage ? cacheRead : null,
      cache_write_tokens: usage ? cacheWrite : null,
      // One credit is one US dollar at list prices (see MODEL_PRICES); budgets sum cost_credits.
      cost_usd: cost,
      cost_credits: cost,
      cost_source: cost != null ? "catalogue_estimate" : null,
      latency_ms: Date.now() - started,
      ok,
      error: errorText,
    });
  }
}

async function callWithBackoff(admin: Admin, args: CallModelArgs<unknown>, messages: Messages) {
  for (let attempt = 0; ; attempt++) {
    args.signal?.throwIfAborted();
    try {
      return await oneCall(admin, args, messages);
    } catch (e) {
      args.signal?.throwIfAborted();
      if (e instanceof AiOutputError || !(e instanceof Anthropic.APIError)) throw e;
      const status = errStatus(e);
      if (status === 401 || status === 402 || status === 403) throw new AiBlockedError(status, safeMessage(e));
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
      ? { type: "text" as const, text: p.text, ...cacheControl(p.cache) }
      : { type: "image" as const, source: { type: "base64" as const, media_type: p.mime, data: p.base64 }, ...cacheControl(p.cache) },
  );
  const messages: Messages = [{ role: "user", content }];
  const a = args as CallModelArgs<unknown>;

  let active = a;
  let firstRes;
  try {
    firstRes = await callWithBackoff(supabaseAdmin, active, messages);
  } catch (e) {
    if (!(e instanceof AiTruncatedError)) throw e;
    // A cut-off reply is never sent for JSON correction: half an answer can't be corrected.
    // Ask the original question once more with twice the room; a second cut-off fails the job.
    args.signal?.throwIfAborted();
    active = { ...a, maxTokens: doubledOutputTokens(a.maxTokens) };
    firstRes = await callWithBackoff(supabaseAdmin, active, messages);
  }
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
  const secondRes = await callWithBackoff(supabaseAdmin, active, retryMessages);
  const parsed = args.schema.safeParse(extractJson(secondRes.text));
  if (!parsed.success) throw new Error("The AI returned data in the wrong format twice");
  return { data: parsed.data, model: secondRes.model };
}
