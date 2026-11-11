import { describe, expect, it } from "vitest";
import { secondReadFor } from "./reader-policy";

const clear = { text: "Reflection", legibility: "clear" as const };
const short = { type: "short", max_marks: 2 };
const oneMark = { type: "short", max_marks: 1 };
const tick = { type: "multiple_choice", max_marks: 1 };

describe("second-reader selection", () => {
  it("does not re-read clear prose without digits or uncertainty", () => expect(secondReadFor(short, clear)).toBe("none"));
  it("re-reads an ordinary answer containing a digit", () => expect(secondReadFor(short, { ...clear, text: "Answer 2" })).toBe("second"));
  it("re-reads explicit uncertainty markers", () => {
    expect(secondReadFor(short, { ...clear, text: "[?]" })).toBe("second");
    expect(secondReadFor(short, { ...clear, text: "[reflection/refraction]" })).toBe("second");
  });
  it("re-reads unclear and illegible answers", () => {
    expect(secondReadFor(short, { ...clear, legibility: "some_uncertain" })).toBe("second");
    expect(secondReadFor(short, { ...clear, legibility: "illegible" })).toBe("second");
    expect(secondReadFor(short, undefined)).toBe("second");
  });
  it("always re-reads graph and diagram answers", () => expect(secondReadFor({ type: "graph_diagram", max_marks: 2 }, clear)).toBe("second"));
  it("always sends an extended answer to the strongest reader", () => {
    expect(secondReadFor({ type: "extended", max_marks: 6 }, clear)).toBe("best");
    expect(secondReadFor({ type: "short", max_marks: 6 }, clear)).toBe("best");
  });
  it("reads a tick box or one-mark answer once when the first reader was sure, digits or not", () => {
    expect(secondReadFor(tick, { ...clear, text: "[ticked box: C]" })).toBe("none");
    expect(secondReadFor(oneMark, { ...clear, text: "3" })).toBe("none");
  });
  it("still re-reads a tick box or one-mark answer the first reader was unsure of", () => {
    expect(secondReadFor(tick, { ...clear, text: "[ticked box: A/C]" })).toBe("second");
    expect(secondReadFor(oneMark, { ...clear, legibility: "some_uncertain" })).toBe("second");
    expect(secondReadFor(tick, undefined)).toBe("second");
  });
});
