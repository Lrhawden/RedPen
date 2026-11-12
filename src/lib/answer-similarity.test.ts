import { describe, expect, it } from "vitest";
import { answerWords, groupByWording, guidanceEntry, wordingSimilarity } from "./answer-similarity";

describe("comparing wording", () => {
  it("ignores case, punctuation, filler words, word endings and word order", () => {
    expect(wordingSimilarity("The particles collide more often.", "particles colliding more often")).toBe(1);
    expect(wordingSimilarity("more frequent collisions, particles", "Particles: more frequent collision")).toBe(1);
  });
  it("treats H₂O and H2O as the same", () => {
    expect(wordingSimilarity("copper chloride + H₂O", "Copper chloride + H2O")).toBe(1);
  });
  it("tells different answers apart", () => {
    expect(wordingSimilarity("copper chloride + water", "copper chloride + H2O")).toBeLessThan(0.8);
    expect(wordingSimilarity("increases", "decreases")).toBe(0);
  });
  it("keeps both of a reader's two readings and drops crossed-out and unreadable work", () => {
    expect([...answerWords("[reflection/refraction] ~~diffraction~~ [?]")].sort()).toEqual(["reflection", "refraction"]);
  });
});

describe("grouping a question's answers", () => {
  it("puts alike answers together, largest group first", () => {
    const a = (t: string) => ({ transcription: t });
    const groups = groupByWording([a("H2O"), a("water"), a("H₂O"), a("h2o."), a("Water")]);
    expect(groups.map((g) => g.map((x) => x.transcription))).toEqual([["H2O", "H₂O", "h2o."], ["water", "Water"]]);
  });
});

describe("saving a decision for future marking", () => {
  it("accepts full marks, rejects none, and notes part marks", () => {
    expect(guidanceEntry("copper chloride + water", 2, 2)).toEqual({ list: "accept", text: "copper chloride + water" });
    expect(guidanceEntry("H2O", 0, 1)).toEqual({ list: "reject", text: "H2O (teacher gave 0)" });
    expect(guidanceEntry("copper chloride + H2O", 1, 2)).toEqual({ list: "accept", text: "copper chloride + H2O (worth 1 of 2 marks, teacher's decision)" });
    expect(guidanceEntry("  ", 1, 2)).toBeNull();
  });
});
