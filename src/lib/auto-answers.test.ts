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

describe("tick boxes with recorded options", () => {
  const bone = { type: "multiple_choice", max_marks: 1, question_text: "In which part of a bone are blood cells produced?\nOptions: 1 Bone marrow | 2 Ends of bone | 3 Cartilage", mark_scheme: "Bone marrow (1)\nCorrect option: 1 Bone marrow" };
  const eye = { type: "multiple_choice", max_marks: 1, question_text: "Which part of the eye does the same job as the aperture?\nOptions: A Iris | B Cornea | C Pupil | D Retina", mark_scheme: "Pupil (1)\nCorrect option: C Pupil" };
  it("are marked by the option chosen, not by where its box is", () => {
    expect(autoMcq(bone, a("[chosen: Bone marrow]", "single"))).toMatchObject({ kind: "mark", marks: 1, correct: "Bone marrow" });
    expect(autoMcq(bone, a("[chosen: 2 Ends of bone]", "single"))).toMatchObject({ kind: "mark", marks: 0, reason: "Chose 2 Ends of bone. The correct option is 1 Bone marrow." });
    expect(autoMcq(eye, a("[chosen: C Pupil]", "single"))).toMatchObject({ kind: "mark", marks: 1, correct: "C Pupil" });
    expect(autoMcq(eye, a("[chosen: D Retina]", "single"))).toMatchObject({ kind: "mark", marks: 0 });
  });
  it("give zero for two choices left standing", () => {
    expect(autoMcq(eye, a("[chosen: A Iris] [chosen: C Pupil]", "single"))).toEqual({ kind: "multiple", correct: "C Pupil", marks: 0, reason: "more than one option chosen" });
  });
  it("go to an AI marker, who is shown the image, when the reading does not name an option", () => {
    expect(autoMcq(bone, a("[chosen: middle box]", "single"))).toEqual({ kind: "ai" });
    expect(autoMcq(bone, a("[ticked box: second option shown]", "single"))).toEqual({ kind: "ai" });
    expect(autoMcq(eye, a("[chosen: B Cornea/C Pupil]", "single"))).toEqual({ kind: "ai" });
    expect(autoMcq(bone, a("[chosen: Bone marrow]", "unclear"))).toEqual({ kind: "ai" });
  });
  it("go to an AI marker when the mark scheme does not say which option is right", () => {
    expect(autoMcq({ ...bone, mark_scheme: "The soft tissue inside (1)" }, a("[chosen: Bone marrow]", "single"))).toEqual({ kind: "ai" });
  });
  it("use the letter in a reader's note on a paper set up before options were recorded", () => {
    const old = { type: "multiple_choice", mark_scheme: "C gamma" };
    expect(autoMcq(old, a("[chosen: C gamma]", "single"))).toMatchObject({ kind: "mark", marks: 1 });
    expect(autoMcq(old, a("[chosen: A alpha]", "single"))).toMatchObject({ kind: "mark", marks: 0 });
    expect(autoMcq(old, a("[chosen: 3rd box of 4]", "single"))).toEqual({ kind: "ai" });
  });
});
