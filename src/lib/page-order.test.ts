import { describe, expect, it } from "vitest";
import { ORDER_PROMPT, validOrder } from "./page-order";

describe("a suggested page order", () => {
  it("is accepted when it rearranges every page exactly once", () => {
    expect(validOrder([2, 1, 3], 3)).toEqual([1, 0, 2]);
    expect(validOrder([1], 1)).toEqual([0]);
  });
  it("is rejected when a page is missing, repeated or made up", () => {
    expect(validOrder([1, 2], 3)).toBeNull();
    expect(validOrder([1, 1, 2], 3)).toBeNull();
    expect(validOrder([1, 2, 4], 3)).toBeNull();
    expect(validOrder([0, 1, 2], 3)).toBeNull();
    expect(validOrder([1, 2, 3, 3], 3)).toBeNull();
  });
  it("is rejected when it is not a list of whole numbers", () => {
    expect(validOrder("2,1,3", 3)).toBeNull();
    expect(validOrder([1.5, 2, 3], 3)).toBeNull();
    expect(validOrder(["1", "2", "3"], 3)).toBeNull();
    expect(validOrder(null, 3)).toBeNull();
  });
});

describe("the ordering request", () => {
  it("names the page count and the paper's question numbers, and asks for nothing about the student", () => {
    const p = ORDER_PROMPT(4, ["1(a)", "1(b)", "2"]);
    expect(p).toContain("PAGE 1 to PAGE 4");
    expect(p).toContain("1(a), 1(b), 2");
    expect(p).not.toMatch(/\bname\b/i);
  });
});
