import { describe, expect, it } from "vitest";
import { markNote, readMarkNote, scaledMarks, withMarkNote, withMarkTable } from "./mark-note";

describe("a question worth more or fewer marks on the paper than in the mark scheme", () => {
  it("reads the note paper set-up writes", () => {
    expect(readMarkNote(`Moves down\n${markNote(1, 2)}`)).toEqual({ scheme: 1, paper: 2 });
    expect(readMarkNote(`Substitution (1)\nAnswer (1)\nUnit (1)\n${markNote(3, 2)}`)).toEqual({ scheme: 3, paper: 2 });
    expect(readMarkNote("Moves down (1)")).toBeNull();
    expect(readMarkNote(markNote(2, 2))).toBeNull();
  });

  it("gives the same share of the paper's marks, a half rounding up", () => {
    expect([0, 1].map((n) => scaledMarks(n, 1, 2))).toEqual([0, 2]);
    expect([0, 1, 2, 3].map((n) => scaledMarks(n, 3, 2))).toEqual([0, 1, 1, 2]);
    expect([0, 1, 2].map((n) => scaledMarks(n, 2, 1))).toEqual([0, 1, 1]);
    expect([0, 1, 2].map((n) => scaledMarks(n, 2, 3))).toEqual([0, 2, 3]);
  });

  it("tells markers what to give for each mark the mark scheme awards", () => {
    const text = withMarkTable(`Moves down\n${markNote(1, 2)}`, 2);
    expect(text).toContain("Marks to give out of 2: an answer earning 0 of the mark scheme's marks gets 0; 1 gets 2.");
    expect(withMarkTable(`A (1)\nB (1)\nC (1)\n${markNote(3, 2)}`, 2)).toContain("1 gets 1; 2 gets 1; 3 gets 2.");
  });

  it("leaves a mark scheme with no note, or a note the marks no longer match, as it is", () => {
    expect(withMarkTable("Moves down (1)", 1)).toBe("Moves down (1)");
    const stale = `Moves down\n${markNote(1, 2)}`;
    expect(withMarkTable(stale, 1)).toBe(stale);
  });

  it("ends the stored mark scheme with the note only when the two really differ", () => {
    expect(withMarkNote("Moves down", 1, 2)).toBe(`Moves down\n${markNote(1, 2)}`);
    expect(withMarkNote("Moves down (1)", 1, 1)).toBe("Moves down (1)");
    expect(withMarkNote("Moves down (1)", null, 2)).toBe("Moves down (1)");
    expect(withMarkNote("Moves down (1)", 0, 2)).toBe("Moves down (1)");
  });

  it("does not write the note twice when the extractor has already written one", () => {
    const once = withMarkNote("Moves down", 1, 2);
    expect(withMarkNote(once, 1, 2)).toBe(once);
    expect(withMarkNote(once, 2, 2)).toBe("Moves down");
  });
});
