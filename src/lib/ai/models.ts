import type { ModelProfile } from "./profiles";

/**
 * Claude model catalogue: the ids ScanMark can call and what they cost.
 * Which job uses which model is decided in ./profiles, one line per job.
 */
export const CLAUDE = {
  opus: "claude-opus-5-5",
  sonnet: "claude-sonnet-5-5",
  haiku: "claude-haiku-5-5",
} as const;
export type ClaudeModel = (typeof CLAUDE)[keyof typeof CLAUDE];

/** The model tier ("opus", "sonnet", "haiku"). Independent passes use different tiers so their mistakes are less correlated. */
export const modelFamily = (id: string) => id.split("-")[1] ?? id;

/** Haiku has no server-side refusal fallback; asking for one there is an error. */
export const supportsRefusalFallback = (id: string) => modelFamily(id) !== "haiku";

export const reasoningEffortFor = (kind: string, role: string, profile: ModelProfile = "premium"): "low" | "medium" =>
  profile === "premium" && kind === "mark_script" && (role === "Strict" || role === "Sceptic") ? "medium" : "low";

interface Price { threshold?: number; input: number; output: number; cachedInput: number; cacheWrite: number; longInput?: number; longOutput?: number; longCachedInput?: number; longCacheWrite?: number }
const perMillion = (input: number, output: number, cachedInput: number): Price => ({ input: input / 1e6, output: output / 1e6, cachedInput: cachedInput / 1e6, cacheWrite: (input * 1.25) / 1e6 });

/**
 * Anthropic list prices in US dollars per token, 3 November 2026.
 * Spend is recorded and budgeted in this unit: one "credit" is one US dollar at these prices.
 * Opus 5 and Opus 4.8 are listed because a refused request can be served by them.
 */
export const MODEL_PRICES: Record<string, Price> = {
  "claude-opus-5-5": perMillion(4, 20, 0.2),
  "claude-sonnet-5-5": perMillion(2, 10, 0.1),
  "claude-haiku-5-5": { ...perMillion(0.1, 0.5, 0.01), threshold: 100_000, longInput: 0.5 / 1e6, longOutput: 2.5 / 1e6, longCachedInput: 0.05 / 1e6, longCacheWrite: 0.625 / 1e6 },
  "claude-opus-5": perMillion(5, 25, 0.5),
  "claude-opus-4-8": perMillion(5, 25, 0.5),
};

/**
 * Estimated cost in US dollars. `input` is the whole prompt, including any tokens
 * read from or written to the cache, which are then priced at their own rates.
 */
export function estimateCostUsd(model: string, input?: number, output?: number, cached = 0, cacheWrite = 0): number | null {
  const p = MODEL_PRICES[model];
  if (!p || input == null || output == null) return null;
  const long = p.threshold != null && input > p.threshold;
  const rateIn = long ? p.longInput ?? p.input : p.input;
  const rateOut = long ? p.longOutput ?? p.output : p.output;
  const rateCache = long ? p.longCachedInput ?? p.cachedInput : p.cachedInput;
  const rateWrite = long ? p.longCacheWrite ?? p.cacheWrite : p.cacheWrite;
  const read = Math.min(input, Math.max(0, cached));
  const written = Math.min(input - read, Math.max(0, cacheWrite));
  return (input - read - written) * rateIn + read * rateCache + written * rateWrite + output * rateOut;
}
