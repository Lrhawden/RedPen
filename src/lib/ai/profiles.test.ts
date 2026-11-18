import { describe, expect, it } from "vitest";
import { CLAUDE, MODEL_PRICES, modelFamily } from "./models";
import { MARKING_MODELS, PAPER_MODELS } from "./profiles";

describe("job model assignments", () => {
  it("keeps the two readers on different models", () => {
    expect(modelFamily(MARKING_MODELS.reader)).not.toBe(modelFamily(MARKING_MODELS.secondReader));
  });
  it("marks ordinary answers twice on the cheapest model and settles their disagreements on a stronger one", () => {
    expect(MARKING_MODELS).toMatchObject({ marker: CLAUDE.haiku, meaning: CLAUDE.haiku });
    expect(modelFamily(MARKING_MODELS.referee)).not.toBe(modelFamily(MARKING_MODELS.marker));
  });
  it("keeps the two mark-scheme expansion passes on different models", () => {
    expect(modelFamily(PAPER_MODELS.expandA)).not.toBe(modelFamily(PAPER_MODELS.expandB));
  });
  it("only assigns models that have a price", () => {
    const assigned = [...Object.values(PAPER_MODELS), ...Object.values(MARKING_MODELS)];
    for (const id of assigned) expect(MODEL_PRICES[id], id).toBeDefined();
  });
  it("puts the jobs that run on every page and every answer on the cheapest model", () => {
    expect(MARKING_MODELS).toMatchObject({ reader: CLAUDE.haiku, marker: CLAUDE.haiku, feedback: CLAUDE.haiku });
  });
  it("puts extended answers, and whatever the markers cannot settle, on the middle model", () => {
    expect(MARKING_MODELS).toMatchObject({ extendedMarker: CLAUDE.sonnet, extendedMeaning: CLAUDE.sonnet, sceptic: CLAUDE.sonnet, referee: CLAUDE.sonnet });
  });
  it("uses the strongest model for no job that runs on every script", () => {
    expect(Object.values(MARKING_MODELS)).not.toContain(CLAUDE.opus);
  });
});
