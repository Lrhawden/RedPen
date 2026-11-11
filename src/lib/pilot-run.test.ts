import { describe, expect, it } from "vitest";
import { pilotRunStats, type PilotAnswer } from "./pilot";

const row = (script_id: string, edited = false): PilotAnswer => ({ answer_id: `a-${script_id}`, script_id, student: "Pupil", question: "1", type: "short", pilot_marks: 2, marks: 2, strict_marks: 2, transcription_edited: edited });

describe("pilot run summary", () => {
  it("reports agreement, the unedited-reading proxy and cost per script", () => {
    expect(pilotRunStats([row("s1"), row("s2", true)], { s1: 0.5, s2: 1.5 })).toMatchObject({ scripts: 2, compared: 2, exactPct: 100, readingAccuracyPct: 50, creditsPerScript: 1 });
  });
  it("does not invent agreement when no teacher mark exists", () => {
    expect(pilotRunStats([{ ...row("s1"), pilot_marks: null }], {}).exactPct).toBeNull();
  });
  it("has no cost per script when there are no scripts", () => expect(pilotRunStats([], {}).creditsPerScript).toBeNull());
});
