import type { ModelProfile } from "./profiles";

/**
 * Model roles. Independent passes deliberately use different model families
 * so their mistakes are less correlated. Retention depends on the selected endpoint.
 */
export const MODELS = {
  extract: "openai/gpt-6-astra",
  readerA: "openai/gpt-6-astra",
  readerB: "google/gemini-3.1-pro-preview",
  markerA: "openai/gpt-6-astra",
  markerB: "google/gemini-3.1-pro-preview",
  referee: "google/gemini-3.1-pro-preview",
  feedback: "google/gemini-3.1-flash-lite",
} as const;
export type ModelRole = keyof typeof MODELS;

/** Gateway responses may omit the vendor prefix; keep the prefix when the family matches, else take the response as-is. */
export function servedModelId(requested: string, responded: string): string {
  if (!responded) return requested;
  if (responded.includes("/")) return responded;
  const vendor = requested.split("/")[0];
  return `${vendor}/${responded}`;
}

export const modelFamily = (id: string) => id.split("/")[0] ?? id;

export const reasoningEffortFor = (kind: string, role: string, profile: ModelProfile = "premium"): "low" | "medium" =>
  profile === "premium" && kind === "mark_script" && (role === "Strict" || role === "Sceptic") ? "medium" : "low";

/** Astra's minimum is low; Gemini Chat Completions accepts the normalised reasoning object. */
export const geminiReasoningFor = (kind: string, profile: ModelProfile = "premium") =>
  kind === "read_page" || (profile === "economy" && kind === "mark_script") ? { reasoning: { effort: "low" } } : {};

/** Verified workspace credit prices from the gateway catalogue, 8 November 2026.
 * These are credits, NOT USD. Do not invent a credits-to-dollar conversion.
 */
export const MODEL_PRICES: Record<string, { threshold?: number; input: number; output: number; cachedInput: number; cacheWrite?: number; longInput?: number; longOutput?: number; longCachedInput?: number; longCacheWrite?: number }> = {
  "openai/gpt-6-astra": { threshold: 272000, input: 0.00004, output: 0.0002, cachedInput: 0.000004, cacheWrite: 0.00005, longInput: 0.00008, longOutput: 0.0003, longCachedInput: 0.000008, longCacheWrite: 0.0001 },
  "openai/gpt-6-luna": { threshold: 272000, input: 0.0000004, output: 0.000002, cachedInput: 0.00000004, longInput: 0.0000008, longOutput: 0.000003, longCachedInput: 0.00000008 },
  "google/gemini-3.1-pro-preview": { threshold: 200000, input: 0.000008, output: 0.000048, cachedInput: 0.0000008, longInput: 0.000016, longOutput: 0.000072, longCachedInput: 0.0000016 },
  "google/gemini-3.8-flash": { input: 0.000003, output: 0.000015, cachedInput: 0.0000003 },
  "google/gemini-3.1-flash-lite": { input: 0.000001, output: 0.000006, cachedInput: 0.0000001 },
};

export function estimateCostCredits(model: string, input?: number, output?: number, cached = 0, cacheWrite = 0): number | null {
  const p = MODEL_PRICES[model];
  if (!p || input == null || output == null) return null;
  const long = p.threshold != null && input > p.threshold;
  const rateIn = long ? p.longInput ?? p.input : p.input;
  const rateOut = long ? p.longOutput ?? p.output : p.output;
  const rateCache = long ? p.longCachedInput ?? p.cachedInput : p.cachedInput;
  const cache = Math.min(input, Math.max(0, cached));
  const rateWrite = long ? p.longCacheWrite ?? p.cacheWrite : p.cacheWrite;
  return (input - cache) * rateIn + cache * rateCache + output * rateOut + Math.max(0, cacheWrite) * (rateWrite ?? 0);
}

export function responseCost(raw: unknown): { usd: number | null; credits: number | null } {
  const r = raw && typeof raw === "object" ? raw as Record<string, unknown> : {};
  const nonnegative = (v: unknown) => typeof v === "number" && Number.isFinite(v) && v >= 0 ? v : null;
  return { usd: nonnegative(r["cost_usd"]) ?? (r["cost_currency"] === "usd" ? nonnegative(r["cost"]) : null), credits: nonnegative(r["cost_credits"]) ?? (r["cost_currency"] === "credits" ? nonnegative(r["cost"]) : null) };
}
