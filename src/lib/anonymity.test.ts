import { describe, expect, it } from "vitest";
import { frontPages, strayInk, studentCode, studentCodes } from "./anonymity";

describe("student codes", () => {
  it("is four unambiguous characters from the id, the same every time", () => {
    const c = studentCode("9f1c2b7e-0000-4000-8000-000000000001");
    expect(c).toMatch(/^[0-9A-HJKMNP-TV-Z]{4}$/);
    expect(studentCode("9f1c2b7e-0000-4000-8000-000000000001")).toBe(c);
  });
  it("lengthens only the codes that would clash in a class", () => {
    const a = "ffff0000-0000-4000-8000-000000000001", b = "ffff0001-0000-4000-8000-000000000002", other = "12345678-0000-4000-8000-000000000003";
    expect(studentCode(a)).toBe(studentCode(b));
    const codes = studentCodes([a, b, other]);
    expect(codes.get(a)).not.toBe(codes.get(b));
    expect(codes.get(other)).toHaveLength(4);
    expect(new Set(codes.values()).size).toBe(3);
  });
});

describe("front pages", () => {
  it("are page 1 and the first page with answer spaces", () => {
    expect([...frontPages([2, 3, 4])].sort()).toEqual([1, 2]);
    expect([...frontPages([1, 2])]).toEqual([1]);
    expect([...frontPages([])]).toEqual([1]);
  });
});

describe("stray ink", () => {
  const box = { x: 0.1, y: 0.5, w: 0.8, h: 0.1 };
  const blob = (x0: number, y0: number, x1: number, y1: number) => ({ x0, y0, x1, y1, pixels: 10 });
  it("finds writing outside every answer box", () => {
    const name = blob(0.6, 0.05, 0.9, 0.08), answer = blob(0.2, 0.52, 0.5, 0.56), spill = blob(0.85, 0.55, 0.95, 0.62);
    expect(strayInk([name, answer, spill], [box])).toEqual([name]);
  });
  it("keeps writing just outside a box as part of the answer", () => {
    expect(strayInk([blob(0.2, 0.605, 0.3, 0.62)], [box])).toEqual([]);
  });
});
