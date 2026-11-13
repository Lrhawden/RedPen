import { describe, expect, it } from "vitest";
import { questionKey } from "./question-number";

describe("question numbers", () => {
  it("ignores spaces, brackets and case", () => {
    expect(questionKey("3 (b)(ii)")).toBe(questionKey("3bII"));
    expect(questionKey("01.2")).toBe("01.2");
  });
  it("ignores a leading Q or Question, which readers drop", () => {
    expect(questionKey("Q13(a)")).toBe(questionKey("13(a)"));
    expect(questionKey("Question 4")).toBe(questionKey("4"));
    expect(questionKey("Q.2")).toBe("2");
  });
  it("keeps numbers that only look alike apart", () => {
    expect(questionKey("1(a)")).not.toBe(questionKey("1(b)"));
    expect(questionKey("Q1")).not.toBe(questionKey("Q11"));
  });
});
