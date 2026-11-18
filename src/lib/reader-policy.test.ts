import { describe, expect, it } from "vitest";
import { needsSecondReader } from "./reader-policy";

const clear = { text: "Reflection", legibility: "clear" as const };
const sum = { ...clear, text: "3 / 4.5 = 0.67" };
const unsure = { ...clear, legibility: "some_uncertain" as const };

describe("which answers the second reader checks", () => {
  it("a calculation that contains a digit, however sure the first reader was", () => expect(needsSecondReader({ type: "calculation" }, sum)).toBe(true));
  it("not a calculation left blank or not found", () => {
    expect(needsSecondReader({ type: "calculation" }, { ...clear, text: "" })).toBe(false);
    expect(needsSecondReader({ type: "calculation" }, undefined)).toBe(false);
  });
  it("not prose the first reader was sure of, digits or not", () => {
    expect(needsSecondReader({ type: "short" }, clear)).toBe(false);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "x has 3 dots and K has 2 dots" })).toBe(false);
  });
  it("an answer that is one number, with or without its unit, however sure the first reader was", () => {
    for (const text of ["36", "361", "0", "-3000", "0.5 A", "3000N", "9.8 m/s^2", "150 000 J", "12.5 %"]) expect(needsSecondReader({ type: "short" }, { ...clear, text }), text).toBe(true);
    for (const text of ["B", "less heat", "3 dots on each", "36 because the forces are balanced", "copper\nzinc"]) expect(needsSecondReader({ type: "short" }, { ...clear, text }), text).toBe(false);
  });
  it("a written answer the first reader was unsure of", () => {
    expect(needsSecondReader({ type: "short" }, unsure)).toBe(true);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "[reflection/refraction]" })).toBe(true);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "it [?] the light" })).toBe(true);
    expect(needsSecondReader({ type: "short" }, { ...clear, text: "a[?] b[?]", legibility: "illegible" })).toBe(true);
    expect(needsSecondReader({ type: "calculation" }, { ...unsure, text: "no working shown" })).toBe(true);
    expect(needsSecondReader({ type: null }, unsure)).toBe(true);
  });
  it("not an unsure answer that was left blank", () => expect(needsSecondReader({ type: "short" }, { ...unsure, text: " " })).toBe(false));
  it("not tick boxes or diagrams, whose image the markers are sent anyway", () => {
    expect(needsSecondReader({ type: "multiple_choice" }, { ...unsure, text: "[chosen: B Cornea/C Pupil]" })).toBe(false);
    expect(needsSecondReader({ type: "graph_diagram" }, unsure)).toBe(false);
  });
  it("not extended answers, by type or by marks", () => {
    expect(needsSecondReader({ type: "extended" }, { ...unsure, text: "A long answer with 2 stages." })).toBe(false);
    expect(needsSecondReader({ type: "short", max_marks: 6 }, unsure)).toBe(false);
    expect(needsSecondReader({ type: "short", max_marks: 3 }, unsure)).toBe(true);
  });
});
