import { describe, expect, it } from "vitest";
import { oneLetterApart, possibleMisread } from "./misread";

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
