import { describe, expect, it } from "vitest";
import { estimateCostCredits, modelFamily, reasoningEffortFor } from "./models";
import { modelsFor, PROFILE_MODELS } from "./profiles";

describe("selectable model profiles", () => {
  it.each(["economy", "premium"] as const)("%s keeps independent reader and marker companies", (profile) => {
    const m = modelsFor(profile);
    expect(modelFamily(m.readerA)).not.toBe(modelFamily(m.readerB));
    expect(modelFamily(m.markerA)).not.toBe(modelFamily(m.markerB));
  });
  it("uses the requested Economy assignments", () => {
    expect(PROFILE_MODELS.economy).toMatchObject({ readerA: "google/gemini-3.8-flash", readerB: "openai/gpt-6-luna", markerA: "openai/gpt-6-luna", markerB: "google/gemini-3.8-flash", sceptic: "google/gemini-3.1-pro-preview", referee: "openai/gpt-6-astra", feedback: "google/gemini-3.1-flash-lite" });
  });
  it("Economy markers always use low reasoning", () => {
    expect(reasoningEffortFor("mark_script", "Strict", "economy")).toBe("low");
    expect(reasoningEffortFor("mark_script", "Sceptic", "economy")).toBe("low");
  });
  it("prices Luna from its verified catalogue rates", () => expect(estimateCostCredits("openai/gpt-6-luna", 1000, 100)).toBeCloseTo(0.0006));
});
