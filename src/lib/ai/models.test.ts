import { describe, expect, it } from "vitest";
import { MODELS, estimateCostCredits, geminiReasoningFor, modelFamily, reasoningEffortFor, responseCost, servedModelId } from "./models";

describe("model independence", () => {
  it("Reader A and Reader B are different model families", () => expect(modelFamily(MODELS.readerA)).not.toBe(modelFamily(MODELS.readerB)));
  it("Marker A and Marker B are different model families", () => expect(modelFamily(MODELS.markerA)).not.toBe(modelFamily(MODELS.markerB)));
});

describe("servedModelId", () => {
  it("keeps a full id from the response", () => expect(servedModelId("openai/gpt-6-astra", "google/gemini-3.1-pro-preview")).toBe("google/gemini-3.1-pro-preview"));
  it("adds the vendor prefix to a bare id", () => expect(servedModelId("openai/gpt-6-astra", "gpt-6-astra-2026-09")).toBe("openai/gpt-6-astra-2026-09"));
  it("falls back to the requested id", () => expect(servedModelId("openai/gpt-6-astra", "")).toBe("openai/gpt-6-astra"));
});

describe("reasoning and costs", () => {
  it("Strict and Sceptic markers use medium effort", () => {
    expect(reasoningEffortFor("mark_script", "Strict")).toBe("medium");
    expect(reasoningEffortFor("mark_script", "Sceptic")).toBe("medium");
  });
  it("readers and extraction stay low", () => {
    expect(reasoningEffortFor("read_page", "readerA")).toBe("low");
    expect(reasoningEffortFor("extract_paper", "Extract")).toBe("low");
    expect(geminiReasoningFor("read_page")).toEqual({ reasoning: { effort: "low" } });
    expect(geminiReasoningFor("mark_script")).toEqual({});
  });
  it("estimates costs in credits from verified token prices", () => expect(estimateCostCredits(MODELS.markerA, 1000, 100)).toBeCloseTo(0.06));
  it("accounts for cached tokens", () => expect(estimateCostCredits(MODELS.markerA, 1000, 100, 500)).toBeCloseTo(0.042));
  it("adds gateway cache-write charges", () => expect(estimateCostCredits(MODELS.markerA, 1000, 100, 0, 200)).toBeCloseTo(0.07));
  it("uses the requested cheaper feedback model", () => expect(MODELS.feedback).toBe("google/gemini-3.1-flash-lite"));
  it("uses long-context rates", () => expect(estimateCostCredits(MODELS.readerB, 200001, 100)).toBeCloseTo(3.207216));
  it("does not invent unknown usage or model costs", () => {
    expect(estimateCostCredits(MODELS.readerA, undefined, 100)).toBeNull();
    expect(estimateCostCredits("unknown", 100, 100)).toBeNull();
  });
  it("only records dollars when explicitly denominated as USD", () => {
    expect(responseCost({ cost: 10, cost_currency: "credits" })).toEqual({ usd: null, credits: 10 });
    expect(responseCost({ cost_usd: 0.05 })).toEqual({ usd: 0.05, credits: null });
    expect(responseCost({ cost: 10 })).toEqual({ usd: null, credits: null });
  });
});
