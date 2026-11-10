import { describe, expect, it } from "vitest";
import { autoMcq, singleCorrectOption, transcribedOptions } from "./auto-answers";

const q = { type: "multiple_choice", mark_scheme: "Award 1 mark for C" };
const a = (transcription: string, reading_status = "agree") => ({ transcription, reading_status });

describe("MCQ rule marking", () => {
  it("accepts one explicit option key only", () => {
    expect(singleCorrectOption("Award 1 mark for C")).toBe("C");
    expect(singleCorrectOption("A and C")).toBeNull();
    expect(singleCorrectOption("catalyst speeds up a reaction")).toBeNull();
  });
  it("marks case-insensitively and ignores brackets", () => {
    expect(autoMcq(q, a("(c)"))).toMatchObject({ kind: "mark", marks: 1 });
    expect(autoMcq(q, a("[ticked box: A]"))).toMatchObject({ kind: "mark", marks: 0 });
  });
  it("gives zero for more than one option with the exact reason", () => {
    expect(autoMcq(q, a("[circled: A and C]"))).toEqual({ kind: "multiple", correct: "C", marks: 0, reason: "more than one option chosen" });
  });
  it("uses AI for unclear readings, prose or missing letters", () => {
    expect(autoMcq(q, a("[A/C]"))).toEqual({ kind: "ai" });
    expect(autoMcq(q, a("c", "unclear"))).toEqual({ kind: "ai" });
    expect(autoMcq(q, a("a catalyst"))).toEqual({ kind: "ai" });
    expect(autoMcq(q, a("no answer written"))).toEqual({ kind: "ai" });
  });
  it("does not interpret duplicate notation as two choices", () => expect(transcribedOptions("C C").letters).toEqual(["C"]));
});
