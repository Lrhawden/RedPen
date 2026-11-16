import { describe, expect, it } from "vitest";
import { alternativesQuery, keyIssue, keyQueries, openQueries } from "./answer-key";

const q = (mark_scheme: string, extra: Partial<{ id: string; type: string; question_text: string }> = {}) => ({ id: "q", type: "short", question_text: "", mark_scheme, ...extra });

describe("alternativesQuery", () => {
  it("asks about a short answer whose slash can be read two ways", () => {
    const found = alternativesQuery("X: lens (1)\nY: retinal/optical nerve (1)")!;
    expect(found.message).toContain('"retinal/optical nerve"');
    expect(found.readings.map((r) => r.label)).toEqual(["retinal nerve / optical nerve", "retinal / optical nerve"]);
  });
  it("rewrites only that line of the mark scheme", () => {
    const [shared, split] = alternativesQuery("X: lens (1)\nY: retinal/optical nerve (1)")!.readings;
    expect(shared!.scheme).toBe("X: lens (1)\nY: retinal nerve / optical nerve (1)");
    expect(split!.scheme).toBe("X: lens (1)\nY: retinal / optical nerve (1)");
  });
  it("is settled once a reading has been chosen", () => {
    for (const r of alternativesQuery("retinal/optical nerve")!.readings) expect(alternativesQuery(r.scheme)).toBeNull();
  });
  it("shares words before the slash as well as after it", () => {
    expect(alternativesQuery("a rainbow/colour spectrum")!.readings.map((r) => r.label)).toEqual(["a rainbow spectrum / a colour spectrum", "a rainbow / colour spectrum"]);
    expect(alternativesQuery("white substance/powder")!.readings.map((r) => r.label)).toEqual(["white substance / white powder", "white substance / powder"]);
  });
  it("handles three alternatives", () => {
    expect(alternativesQuery("same atoms/particles/circles")!.readings[0]!.label).toBe("same atoms / same particles / same circles");
  });
  it("leaves plain alternatives alone", () => {
    expect(alternativesQuery("lens/cornea")).toBeNull();
    expect(alternativesQuery("Heart, Lungs")).toBeNull();
    expect(alternativesQuery("rainbow / colour spectrum")).toBeNull();
  });
  it("leaves letters, numbers, units and formulae alone", () => {
    expect(alternativesQuery("A/C/E")).toBeNull();
    expect(alternativesQuery("region 1/2")).toBeNull();
    expect(alternativesQuery("speed in m/s")).toBeNull();
    expect(alternativesQuery("Oxygen (O₂/O2)")).toBeNull();
  });
  it("leaves sentences alone, where a slash joins whole ideas", () => {
    expect(alternativesQuery("The substance at the end is different from the start/They've joined together")).toBeNull();
    expect(alternativesQuery("There are the same number of atoms/particles/circles at the end as the start")).toBeNull();
  });
  it("takes each comma-separated answer on its own", () => {
    const found = alternativesQuery("Protection, Support/shape of body, producing blood cells")!;
    expect(found.readings.map((r) => r.label)).toEqual(["Support of body / shape of body", "Support / shape of body"]);
    expect(found.readings[1]!.scheme).toBe("Protection, Support / shape of body, producing blood cells");
  });
  it("does not read a decimal point as the end of an answer", () => {
    expect(alternativesQuery("50x0.42 =21 (1)")).toBeNull();
  });
  it("ignores a tick-box question's correct-option line", () => {
    expect(alternativesQuery("Correct option: 2 Scapula/shoulder blade and Humerus")).toBeNull();
  });
});

describe("keyQueries", () => {
  it("asks for the options of a tick-box question that has none", () => {
    const found = keyQueries(q("Pupil", { type: "multiple_choice", question_text: "Which part of the eye?" }));
    expect(found.map((x) => x.kind)).toEqual(["no_correct_option"]);
    expect(found[0]!.message).toContain("Options:");
  });
  it("asks which option is correct when the mark scheme does not say", () => {
    const found = keyQueries(q("see diagram", { type: "multiple_choice", question_text: "Which part?\nOptions: A Iris | B Cornea | C Pupil" }));
    expect(found[0]!.message).toContain("Correct option:");
  });
  it("has nothing to ask about a tick-box question with its options and answer", () => {
    expect(keyQueries(q("Correct option: C Pupil", { type: "multiple_choice", question_text: "Which part?\nOptions: A Iris | B Cornea | C Pupil" }))).toEqual([]);
  });
  it("has nothing to ask about a clear written answer", () => {
    expect(keyQueries(q("Hydrogen"))).toEqual([]);
  });
});

describe("openQueries", () => {
  const questions = [q("retinal/optical nerve", { id: "a" }), q("Hydrogen", { id: "b" }), q("White/Bright light", { id: "c" })];
  it("lists the questions waiting for the teacher", () => {
    expect(openQueries(questions, () => false).map((x) => x.question.id)).toEqual(["a", "c"]);
  });
  it("drops a question the teacher has ticked as checked", () => {
    expect(openQueries(questions, (id) => id === "a").map((x) => x.question.id)).toEqual(["c"]);
  });
});

describe("keyIssue", () => {
  it("words the line that stops a paper being marked ready", () => {
    expect(keyIssue(0)).toBeNull();
    expect(keyIssue(1)).toBe("1 mark scheme line needs your decision on the Answer key tab");
    expect(keyIssue(3)).toBe("3 mark scheme lines need your decision on the Answer key tab");
  });
});
