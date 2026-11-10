import { describe, expect, it } from "vitest";
import { pilotProfileStats, type ProfilePilotAnswer } from "./pilot";

const row = (script_id: string, profile: string, mode: string, edited = false): ProfilePilotAnswer => ({ answer_id: `a-${script_id}`, script_id, student: "Pupil", question: "1", type: "short", pilot_marks: 2, marks: 2, strict_marks: 2, transcription_edited: edited, model_profile: profile, marking_mode: mode });

describe("profile and mode pilot comparison", () => {
  it("reports agreement, unedited-reading proxy and credits per script side by side", () => {
    const result = pilotProfileStats([row("e1", "economy", "standard"), row("p1", "premium", "thorough", true)], { e1: 0.5, p1: 1.5 });
    expect(result).toHaveLength(2);
    expect(result.find((r) => r.key === "economy/standard")).toMatchObject({ exactPct: 100, readingAccuracyPct: 100, creditsPerScript: 0.5 });
    expect(result.find((r) => r.key === "premium/thorough")).toMatchObject({ exactPct: 100, readingAccuracyPct: 0, creditsPerScript: 1.5 });
  });
  it("does not invent agreement when no teacher mark exists", () => {
    const rows = [{ ...row("e1", "economy", "standard"), pilot_marks: null }];
    expect(pilotProfileStats(rows, {})[0]?.exactPct).toBeNull();
  });
});
