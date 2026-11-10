import { describe, it, expect } from "vitest";
import { CLAUDE, MODEL_PRICES, estimateCostUsd, modelFamily, reasoningEffortFor, supportsRefusalFallback } from "./models";

describe("model catalogue", () => {
  it("names the tier of each model", () => {
    expect(modelFamily(CLAUDE.opus)).toBe("opus");
    expect(modelFamily(CLAUDE.sonnet)).toBe("sonnet");
    expect(modelFamily(CLAUDE.haiku)).toBe("haiku");
  });
  it("has a price for every model a job can use", () => {
    for (const id of Object.values(CLAUDE)) expect(MODEL_PRICES[id], id).toBeDefined();
  });
  it("asks for a refusal fallback everywhere except Haiku, which has none", () => {
    expect(supportsRefusalFallback(CLAUDE.opus)).toBe(true);
    expect(supportsRefusalFallback(CLAUDE.sonnet)).toBe(true);
    expect(supportsRefusalFallback(CLAUDE.haiku)).toBe(false);
  });
});

describe("request configuration and cost", () => {
  it("uses medium reasoning for Strict and Sceptic markers", () => {
    expect(reasoningEffortFor("mark_script", "Strict")).toBe("medium");
    expect(reasoningEffortFor("mark_script", "Sceptic")).toBe("medium");
  });
  it("uses low reasoning for other requests", () => {
    expect(reasoningEffortFor("read_page", "readerA")).toBe("low");
    expect(reasoningEffortFor("extract_paper", "extract")).toBe("low");
    expect(reasoningEffortFor("mark_script", "Meaning")).toBe("low");
  });
  it("estimates cost in US dollars from list prices", () => expect(estimateCostUsd(CLAUDE.opus, 1000, 100)).toBeCloseTo(0.006, 7));
  it("prices cached input at the cache-read rate", () => expect(estimateCostUsd(CLAUDE.opus, 1000, 100, 500)).toBeCloseTo(0.0041, 7));
  it("prices cache writes at 1.25 times input", () => expect(estimateCostUsd(CLAUDE.opus, 1000, 100, 0, 200)).toBeCloseTo(0.0062, 7));
  it("uses Haiku's long-prompt rates above 100,000 input tokens", () => {
    expect(estimateCostUsd(CLAUDE.haiku, 100_000, 100)).toBeCloseTo(0.01005, 7);
    expect(estimateCostUsd(CLAUDE.haiku, 100_001, 100)).toBeCloseTo(0.0502505, 7);
  });
  it("prices a call served by a refusal-fallback model", () => expect(estimateCostUsd("claude-opus-4-8", 1000, 100)).toBeCloseTo(0.0075, 7));
  it("does not invent missing costs", () => {
    expect(estimateCostUsd(CLAUDE.opus, undefined, 100)).toBeNull();
    expect(estimateCostUsd("unknown", 100, 100)).toBeNull();
  });
});
