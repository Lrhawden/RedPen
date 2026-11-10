import { describe, expect, it } from "vitest";
import { guidanceForFeedback, scopedMarkingSuffix, sharedMarkingPrefix } from "./marking-prompt";

const args = { header: "BOARD", precedence: "PRECEDENCE", transcriptNote: "NOTE", board: "AQA" };
const guidance = [{ number: "1" }, { number: "2" }, { number: "3" }];

describe("marking prompt scoping", () => {
  it("opens with the same complete paper for every script", () => {
    const first = sharedMarkingPrefix({ ...args, guidance });
    const second = sharedMarkingPrefix({ ...args, guidance });
    expect(first).toBe(second);
    expect(first).toContain('"number":"3"');
  });
  it("keeps everything that varies by student or marker out of the opening", () => {
    const prefix = sharedMarkingPrefix({ ...args, guidance });
    expect(prefix).not.toContain("QUESTION NUMBERS TO MARK");
    expect(prefix).not.toContain("TRANSCRIPT");
  });
  it("lists the questions asked for, the marker's role and the student's answers afterwards", () => {
    const suffix = scopedMarkingSuffix("STRICT", ["2"], [{ number: "2", student_wrote: "x" }]);
    expect(suffix.startsWith('QUESTION NUMBERS TO MARK\n["2"]\nSTRICT\n')).toBe(true);
    expect(suffix).toContain('"student_wrote":"x"');
    expect(suffix).not.toContain('"number":"3"');
  });
  it("passes only below-full-mark item questions to feedback guidance", () => {
    expect(guidanceForFeedback(guidance, [{ number: "2" }])).toEqual([{ number: "2" }]);
  });
});
