import { describe, expect, it } from "vitest";
import { PART_LIMIT_BYTES, partName, planParts } from "./pdf-parts";

const MB = 1024 * 1024;

describe("cutting a big scan into parts", () => {
  it("leaves a file under the limit whole", () => {
    expect(planParts(10 * MB, 60)).toEqual([[0, 60]]);
    expect(planParts(PART_LIMIT_BYTES, 60)).toEqual([[0, 60]]);
  });
  it("cuts a big file into even parts that cover every page once, in order", () => {
    const parts = planParts(200 * MB, 333);
    expect(parts.length).toBe(7);
    expect(parts[0]![0]).toBe(0);
    expect(parts.at(-1)![1]).toBe(333);
    for (let i = 1; i < parts.length; i++) expect(parts[i]![0]).toBe(parts[i - 1]![1]);
    for (const [a, b] of parts) expect((b - a) * (200 * MB / 333)).toBeLessThan(PART_LIMIT_BYTES);
  });
  it("never makes more parts than pages", () => {
    expect(planParts(500 * MB, 3)).toEqual([[0, 1], [1, 2], [2, 3]]);
  });
  it("names parts so they sort in order", () => {
    expect(partName("class scan.pdf", 1, 12)).toBe("class scan part 02 of 12.pdf");
    expect(partName("SCAN.PDF", 0, 3)).toBe("SCAN part 1 of 3.pdf");
  });
});
