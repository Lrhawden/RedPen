import { beforeEach, describe, expect, it, vi } from "vitest";
import { z } from "zod";

const requests: { max_tokens: number; messages: { content: unknown }[]; output_config?: { effort?: string } }[] = [];
const replies: { stop_reason: string; text: string }[] = [];
const logged: Record<string, unknown>[] = [];

vi.mock("@anthropic-ai/sdk", () => {
  class APIError extends Error { status: number | undefined; }
  class Anthropic {
    static APIError = APIError;
    beta = { messages: { stream: (body: { max_tokens: number; messages: { content: unknown }[]; output_config?: { effort?: string } }) => {
      requests.push(body);
      const r = replies.shift()!;
      return { finalMessage: async () => ({ model: "claude-haiku-5-5", stop_reason: r.stop_reason, content: [{ type: "text", text: r.text }], usage: { input_tokens: 10, output_tokens: 5, cache_read_input_tokens: 0, cache_creation_input_tokens: 0 } }) };
    } } };
  }
  return { default: Anthropic };
});
vi.mock("@/integrations/supabase/client.server", () => ({
  supabaseAdmin: { from: () => ({ insert: async (row: Record<string, unknown>) => { logged.push(row); return { error: null }; } }) },
}));

import { AiTruncatedError, callModel } from "./call-model.server";

const args = { teacherId: "t", kind: "extract_paper", role: "extract", model: "claude-haiku-5-5", system: "s", parts: [{ type: "text" as const, text: "q" }], schema: z.object({ a: z.number() }), maxTokens: 2000 };

describe("a reply cut off at its output cap", () => {
  beforeEach(() => { requests.length = 0; replies.length = 0; logged.length = 0; process.env["ANTHROPIC_API_KEY"] = "test"; });

  it("is asked again once, unchanged, with twice the room", async () => {
    replies.push({ stop_reason: "max_tokens", text: '{"a":' }, { stop_reason: "end_turn", text: '{"a":1}' });
    await expect(callModel(args)).resolves.toEqual({ a: 1 });
    expect(requests).toHaveLength(2);
    expect(requests[1]!.max_tokens - requests[0]!.max_tokens).toBe(2000);
    expect(requests[1]!.messages).toEqual(requests[0]!.messages);
  });
  it("records one usage row per request, the cut-off one as failed", async () => {
    replies.push({ stop_reason: "max_tokens", text: "" }, { stop_reason: "end_turn", text: '{"a":2}' });
    await callModel(args);
    expect(logged.map((r) => r["ok"])).toEqual([false, true]);
  });
  it("fails the job if the second reply is cut off too, without a third request", async () => {
    replies.push({ stop_reason: "max_tokens", text: "" }, { stop_reason: "max_tokens", text: "" });
    await expect(callModel(args)).rejects.toBeInstanceOf(AiTruncatedError);
    expect(requests).toHaveLength(2);
  });
  it("keeps the larger room for a JSON correction that follows", async () => {
    replies.push({ stop_reason: "max_tokens", text: "" }, { stop_reason: "end_turn", text: "not json" }, { stop_reason: "end_turn", text: '{"a":3}' });
    await expect(callModel(args)).resolves.toEqual({ a: 3 });
    expect(requests[2]!.max_tokens).toBe(requests[1]!.max_tokens);
  });
});

describe("a part marked for caching", () => {
  beforeEach(() => { requests.length = 0; replies.length = 0; logged.length = 0; process.env["ANTHROPIC_API_KEY"] = "test"; });

  it("is sent with a cache marker on that block only", async () => {
    replies.push({ stop_reason: "end_turn", text: '{"a":1}' });
    await callModel({ ...args, parts: [{ type: "text", text: "the whole mark scheme", cache: true }, { type: "text", text: "this student" }] });
    expect(requests[0]!.messages[0]!.content).toEqual([
      { type: "text", text: "the whole mark scheme", cache_control: { type: "ephemeral" } },
      { type: "text", text: "this student" },
    ]);
  });
  it("can be kept for an hour, and can end on an image", async () => {
    replies.push({ stop_reason: "end_turn", text: '{"a":1}' });
    await callModel({ ...args, parts: [{ type: "text", text: "the whole mark scheme", cache: "1h" }, { type: "image", base64: "AAAA", mime: "image/jpeg", cache: true }, { type: "text", text: "your role" }] });
    expect(requests[0]!.messages[0]!.content).toEqual([
      { type: "text", text: "the whole mark scheme", cache_control: { type: "ephemeral", ttl: "1h" } },
      { type: "image", source: { type: "base64", media_type: "image/jpeg", data: "AAAA" }, cache_control: { type: "ephemeral" } },
      { type: "text", text: "your role" },
    ]);
  });
});

describe("reasoning effort", () => {
  beforeEach(() => { requests.length = 0; replies.length = 0; logged.length = 0; process.env["ANTHROPIC_API_KEY"] = "test"; });

  it("is low unless the caller asks for more", async () => {
    replies.push({ stop_reason: "end_turn", text: '{"a":1}' });
    await callModel(args);
    expect(requests[0]!.output_config).toEqual({ effort: "low" });
  });
  it("is what the caller asks for", async () => {
    replies.push({ stop_reason: "end_turn", text: '{"a":1}' });
    await callModel({ ...args, effort: "medium" });
    expect(requests[0]!.output_config).toEqual({ effort: "medium" });
  });
});
