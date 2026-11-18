import { describe, expect, it } from "vitest";
import { answerWords, groupByWording, guidanceEntry, guidanceWordings, hasReaderNote, wordingSimilarity } from "./answer-similarity";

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
    expect(guidanceEntry("copper chloride + water", 2, 2)).toEqual({ list: "accept", text: "copper chloride + water (full marks, teacher's decision)" });
    expect(guidanceEntry("H2O", 0, 1)).toEqual({ list: "reject", text: "H2O (teacher gave 0)" });
    expect(guidanceEntry("copper chloride + H2O", 1, 2)).toEqual({ list: "accept", text: "copper chloride + H2O (worth 1 of 2 marks, teacher's decision)" });
    expect(guidanceEntry("  ", 1, 2)).toBeNull();
  });
});

describe("reader's notes are not wording", () => {
  // Entries a teacher saved to one paper's guidance, after which right answers were marked wrong.
  const saved = ["[ticked box: second option shown]", "[mark in top box]", "[ticked box: third box from top]", "[diagram: refracted ray continued from the exit point, not bending away from the normal]", "Q: [dihydrogen/hydrogen?] oxide R: carbon oxide"];
  it("are recognised", () => {
    for (const text of saved) expect(hasReaderNote(text), text).toBe(true);
    expect(hasReaderNote("[chosen: C Pupil]")).toBe(true);
    expect(hasReaderNote("moves [?] the normal")).toBe(true);
  });
  it("leave ordinary wording alone, square brackets included", () => {
    expect(hasReaderNote("because blue is reflected")).toBe(false);
    expect(hasReaderNote("pH = -log[H+]")).toBe(false);
    expect(hasReaderNote("~~decreases~~ increases")).toBe(false);
  });
  it("are never saved as guidance", () => {
    expect(guidanceEntry("[chosen: 2nd box of 3]", 1, 1)).toBeNull();
    expect(guidanceEntry("[diagram: line continues straight]", 0, 1)).toBeNull();
  });
  it("are left out of the lists a marker is given, without touching what is stored", () => {
    expect(guidanceWordings(["bone marrow", ...saved, "marrow"])).toEqual(["bone marrow", "marrow"]);
    expect(guidanceWordings(null)).toEqual([]);
  });
});
