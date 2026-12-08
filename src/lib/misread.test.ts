import { describe, expect, it } from "vitest";
import { lookAgain, oneLetterApart, possibleMisread, seenBlank } from "./misread";

describe("oneLetterApart", () => {
  it("finds one changed, added, dropped or swapped letter", () => {
    expect(oneLetterApart("harm", "warm")).toBe(true);
    expect(oneLetterApart("tendan", "tendon")).toBe(true);
    expect(oneLetterApart("retna", "retina")).toBe(true);
    expect(oneLetterApart("lense", "lens")).toBe(true);
    expect(oneLetterApart("pupli", "pupil")).toBe(true);
  });
  it("is false for the same word and for words further apart", () => {
    expect(oneLetterApart("lens", "lens")).toBe(false);
    expect(oneLetterApart("reflection", "refraction")).toBe(false);
    expect(oneLetterApart("iris", "lens")).toBe(false);
    expect(oneLetterApart("ligament", "tendon")).toBe(false);
  });
});

describe("possibleMisread", () => {
  it("finds a word one letter from a word the mark scheme wants", () => {
    expect(possibleMisread("Harm-up", ["Stretching", "warm up"])).toEqual({ written: "harm", expected: "warm" });
    expect(possibleMisread("the tendan", ["Correct option: 1 Tendon"])).toEqual({ written: "tendan", expected: "tendon" });
  });
  it("leaves a reading alone when its words are the mark scheme's own", () => {
    expect(possibleMisread("warm up first", ["Stretching", "warm up"])).toBeNull();
    expect(possibleMisread("the lens", ["X: lens (1)"])).toBeNull();
  });
  it("leaves a different answer alone", () => {
    expect(possibleMisread("ligament", ["Tendon"])).toBeNull();
    expect(possibleMisread("reflection", ["refraction"])).toBeNull();
  });
  it("does not take another form of the same word for a misread", () => {
    expect(possibleMisread("the muscles relax", ["muscle relaxes"])).toBeNull();
    expect(possibleMisread("it absorbed blue", ["absorbs the rest"])).toBeNull();
  });
  it("does not take an everyday word for a misread", () => {
    expect(possibleMisread("it might change colour", ["White/Bright light"])).toBeNull();
  });
  it("catches the misread even when the question prints the misread word", () => {
    expect(possibleMisread("Harm-up", ["Stretching", "warm up"])).not.toBeNull();
  });
  it("ignores a reader's notes and short words", () => {
    expect(possibleMisread("[chosen: 1 Tendan]", ["Tendon"])).toBeNull();
    expect(possibleMisread("a cot", ["cat"])).toBeNull();
  });
  it("has nothing to say when the mark scheme has no words", () => {
    expect(possibleMisread("harm", ["21 (1)"])).toBeNull();
  });
});

describe("lookAgain", () => {
  const a = (transcription: string, reading_status = "single") => ({ transcription, reading_status });
  it("asks for the image when writing was found but nothing was read", () => {
    expect(lookAgain(a(""), ["rainbow"])).toBe("not_read");
    expect(lookAgain(a("~~rainbw~~"), ["rainbow"])).toBe("not_read");
  });
  it("takes an empty reading as blank on a paper read as whole pages, where no ink check is made", () => {
    expect(lookAgain(a(""), ["rainbow"], false)).toBeNull();
  });
  it("asks for the image of an answer that is one number or a letter or two", () => {
    expect(lookAgain(a("4"), ["region 1/2"])).toBe("short");
    expect(lookAgain(a("O"), ["O₂"])).toBe("short");
    expect(lookAgain(a("C."), ["C"])).toBe("short");
  });
  it("asks for the image of a possible misread", () => {
    expect(lookAgain(a("Harm-up"), ["warm up"])).toBe("misread");
  });
  it("leaves an ordinary reading alone", () => {
    expect(lookAgain(a("magnesium oxide"), ["Magnesium Oxide"])).toBeNull();
    expect(lookAgain(a("21 Nm"), ["21 Nm"])).toBeNull();
  });
  it("leaves alone a teacher's reading, an answer filed as blank and one not found", () => {
    expect(lookAgain(a("", "teacher"), ["x"])).toBeNull();
    expect(lookAgain(a("", "blank_auto"), ["x"])).toBeNull();
    expect(lookAgain(a("", "not_found"), ["x"])).toBeNull();
  });
});

describe("seenBlank", () => {
  it("is true only when every marker who read the image found it blank", () => {
    // Print showing through from the back of the sheet passed the ink check on a blank 6(c).
    expect(seenBlank(["unattempted"])).toBe(true);
    expect(seenBlank(["unattempted", "unattempted"])).toBe(true);
    expect(seenBlank(["unattempted", "unsure"])).toBe(false);
    expect(seenBlank(["unattempted", "incorrect"])).toBe(false);
    expect(seenBlank([undefined])).toBe(false);
    expect(seenBlank([])).toBe(false);
  });
});
