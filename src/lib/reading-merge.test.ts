import { describe, expect, it } from "vitest";
import { baseQuestionNumber, mergeReaderAnswers, type ReaderAnswer } from "./reading-merge";

const key = (s: string) => s.replace(/[\s()]/g, "").toLowerCase();
const a = (number: string, text: string, extra: Partial<ReaderAnswer> = {}): ReaderAnswer => ({ number, text, legibility: "clear", answer_area_visible: true, ...extra });

describe("a question returned more than once by a reader", () => {
  it("has its parts joined in order with a new line, not overwritten", () => {
    const out = mergeReaderAnswers([a("3(d)", "Copper chloride"), a("3(d)", "water")], key);
    expect(out).toHaveLength(1);
    expect(out[0]!.text).toBe("Copper chloride\nwater");
    expect(out[0]!.number).toBe("3(d)");
  });
  it("treats a (part N) suffix as the same question", () => {
    const out = mergeReaderAnswers([a("3(d)", "Copper chloride"), a("3(d) (part 2)", "water")], key);
    expect(out.map((x) => [x.number, x.text])).toEqual([["3(d)", "Copper chloride\nwater"]]);
    expect(baseQuestionNumber("5(a) part 2")).toBe("5(a)");
    expect(baseQuestionNumber("5(a): (Part 3)")).toBe("5(a)");
    expect(baseQuestionNumber("5(a)")).toBe("5(a)");
  });
  it("leaves different questions alone and keeps their order", () => {
    const out = mergeReaderAnswers([a("1", "x"), a("2", "y"), a("1", "z")], key);
    expect(out.map((x) => [x.number, x.text])).toEqual([["1", "x\nz"], ["2", "y"]]);
  });
  it("does not add blank lines for an empty part", () => {
    expect(mergeReaderAnswers([a("4", ""), a("4", "ethanol")], key)[0]!.text).toBe("ethanol");
    expect(mergeReaderAnswers([a("4", ""), a("4", "")], key)[0]!.text).toBe("");
  });
  it("takes the worst legibility of its parts", () => {
    expect(mergeReaderAnswers([a("4", "x"), a("4", "y", { legibility: "some_uncertain" })], key)[0]!.legibility).toBe("some_uncertain");
    expect(mergeReaderAnswers([a("4", "x", { legibility: "illegible" }), a("4", "y")], key)[0]!.legibility).toBe("illegible");
  });
  it("is visible if any part is, and ignores text from a part whose area was not visible", () => {
    const out = mergeReaderAnswers([a("4", "guess", { answer_area_visible: false }), a("4", "real")], key)[0]!;
    expect(out.answer_area_visible).toBe(true);
    expect(out.text).toBe("real");
    expect(mergeReaderAnswers([a("4", "", { answer_area_visible: false }), a("4", "", { answer_area_visible: false })], key)[0]!.answer_area_visible).toBe(false);
  });
  it("spans both parts when they sit on the same image, and keeps the first place otherwise", () => {
    const same = mergeReaderAnswers([a("4", "x", { where: { image: 1, top: 20, bottom: 35 } }), a("4", "y", { where: { image: 1, top: 40, bottom: 60 } })], key)[0]!;
    expect(same.where).toEqual({ image: 1, top: 20, bottom: 60 });
    const split = mergeReaderAnswers([a("4", "x", { where: { image: 1, top: 80, bottom: 100 } }), a("4", "y", { where: { image: 2, top: 0, bottom: 20 } })], key)[0]!;
    expect(split.where).toEqual({ image: 1, top: 80, bottom: 100 });
  });
  it("leaves a normal reply, one entry per question, exactly as it was", () => {
    const input = [a("1", "x", { where: { image: 1, top: 1, bottom: 9 } }), a("2", "y", { legibility: "some_uncertain" })];
    expect(mergeReaderAnswers(input, key)).toEqual(input);
  });
});
