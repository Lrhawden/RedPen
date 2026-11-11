import { describe, expect, it } from "vitest";
import { CLAUDE, MODEL_PRICES, modelFamily } from "./models";
import { INTAKE_MODELS, MARKING_MODELS, PAPER_MODELS } from "./profiles";

describe("job model assignments", () => {
  it("keeps the first reader and both second readers on different models", () => {
    expect(modelFamily(MARKING_MODELS.reader)).not.toBe(modelFamily(MARKING_MODELS.secondReader));
    expect(modelFamily(MARKING_MODELS.reader)).not.toBe(modelFamily(MARKING_MODELS.extendedReader));
  });
  it("keeps Strict and Meaning on different models, for ordinary and for extended answers", () => {
    expect(modelFamily(MARKING_MODELS.marker)).not.toBe(modelFamily(MARKING_MODELS.meaning));
    expect(modelFamily(MARKING_MODELS.extendedMarker)).not.toBe(modelFamily(MARKING_MODELS.meaning));
  });
  it("keeps the two mark-scheme expansion passes on different models", () => {
    expect(modelFamily(PAPER_MODELS.expandA)).not.toBe(modelFamily(PAPER_MODELS.expandB));
  });
  it("only assigns models that have a price", () => {
    const assigned = [...Object.values(PAPER_MODELS), ...Object.values(INTAKE_MODELS), ...Object.values(MARKING_MODELS)];
    for (const id of assigned) expect(MODEL_PRICES[id], id).toBeDefined();
  });
  it("puts the jobs that run on every page and every answer on the cheapest model", () => {
    expect(MARKING_MODELS).toMatchObject({ reader: CLAUDE.haiku, marker: CLAUDE.haiku, feedback: CLAUDE.haiku });
  });
  it("puts extended answers, and whatever the markers cannot settle, on the strongest model", () => {
    expect(MARKING_MODELS).toMatchObject({ extendedReader: CLAUDE.opus, extendedMarker: CLAUDE.opus, sceptic: CLAUDE.opus, referee: CLAUDE.opus });
  });
});
