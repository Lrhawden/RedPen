import { describe, expect, it } from "vitest";
import { examinerNotesFor, MAX_NOTES_PER_QUESTION, TOPIC_NOTES } from "./examiner-notes";

describe("examiner notes for a question", () => {
  it("gives a renewable-energy question the replenished rule", () => {
    const notes = examinerNotesFor({ question_text: "Explain what is meant by a renewable energy resource.", mark_scheme: "can be replenished (1)", topic: "Energy resources" });
    expect(notes.join(" ")).toMatch(/replenished/);
    expect(notes.join(" ")).not.toMatch(/half-life/i);
  });

  it("gives a gas pressure question the collisions-with-the-walls rule", () => {
    const notes = examinerNotesFor({ question_text: "Explain why the pressure of the gas in the syringe increases when the volume decreases.", mark_scheme: "particles collide with the walls more often (1)" });
    expect(notes.join(" ")).toMatch(/walls of the container/);
  });

  it("gives a half-life question the 'say what halves' rule, and not particle-model notes for 'alpha particle'", () => {
    const notes = examinerNotesFor({ question_text: "The half-life of the isotope is 6 hours. An alpha particle is emitted. What is meant by half-life?", mark_scheme: "time for the activity or number of unstable nuclei to halve" });
    expect(notes.join(" ")).toMatch(/what halves/);
    expect(notes.join(" ")).not.toMatch(/walls of the container/);
  });

  it("reminds markers to check unit conversions in a power calculation", () => {
    const notes = examinerNotesFor({ question_text: "The kettle has a power of 2.5 kW and is switched on for 3 minutes. Calculate the energy transferred.", mark_scheme: "E = Pt; 2500 × 180 (1); 450 000 J (1)" });
    expect(notes.join(" ")).toMatch(/unit conversion/);
  });

  it("keeps the notes short and is the same every time", () => {
    const q = { question_text: "A student investigates the resistance of a wire in a circuit with an ammeter and a voltmeter. Describe a method.", mark_scheme: "measure p.d. and current; R = V/I" };
    expect(examinerNotesFor(q).length).toBeLessThanOrEqual(MAX_NOTES_PER_QUESTION);
    expect(examinerNotesFor(q)).toEqual(examinerNotesFor(q));
  });

  it("adds nothing to a question outside these topics", () => {
    expect(examinerNotesFor({ question_text: "Name the organ that pumps blood.", mark_scheme: "heart" })).toEqual([]);
  });

  it("keeps every note to one or two sentences", () => {
    for (const t of TOPIC_NOTES) for (const n of t.notes) expect(n.length, n).toBeLessThan(260);
  });
});
