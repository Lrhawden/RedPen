import { describe, expect, it } from "vitest";
import { CLAUDE, MODEL_PRICES, modelFamily, reasoningEffortFor } from "./models";
import { INTAKE_MODELS, MARKING_JOBS, PAPER_MODELS, PROFILE_MODELS, modelsFor } from "./profiles";

describe("job model assignments", () => {
  it.each(["economy", "premium"] as const)("%s gives every marking job its own model line", (profile) => {
    expect(Object.keys(PROFILE_MODELS[profile]).sort()).toEqual([...MARKING_JOBS].sort());
  });
  it.each(["economy", "premium"] as const)("%s keeps the two readers and the two markers on different models", (profile) => {
    const m = modelsFor(profile);
    expect(modelFamily(m.readerA)).not.toBe(modelFamily(m.readerB));
    expect(modelFamily(m.markerA)).not.toBe(modelFamily(m.markerB));
  });
  it("keeps the two mark-scheme expansion passes on different models", () => {
    expect(modelFamily(PAPER_MODELS.expandA)).not.toBe(modelFamily(PAPER_MODELS.expandB));
  });
  it("only assigns models that have a price", () => {
    const assigned = [...Object.values(PAPER_MODELS), ...Object.values(INTAKE_MODELS), ...Object.values(PROFILE_MODELS.economy), ...Object.values(PROFILE_MODELS.premium)];
    for (const id of assigned) expect(MODEL_PRICES[id], id).toBeDefined();
  });
  it("falls back to Premium for an unknown profile", () => expect(modelsFor("something-else")).toBe(PROFILE_MODELS.premium));
  it("Economy puts its high-volume jobs on the cheapest model", () => {
    expect(PROFILE_MODELS.economy).toMatchObject({ readerA: CLAUDE.haiku, markerA: CLAUDE.haiku, feedback: CLAUDE.haiku });
  });
  it("Economy markers always use low reasoning", () => {
    expect(reasoningEffortFor("mark_script", "Strict", "economy")).toBe("low");
    expect(reasoningEffortFor("mark_script", "Sceptic", "economy")).toBe("low");
  });
});
