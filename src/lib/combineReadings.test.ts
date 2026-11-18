import { describe, expect, it } from "vitest";
import { combineReadings, isUnsure, numbersOf, operatorsOf, readingChanged, similarity } from "./combineReadings";

const c = (text: string, legibility: "clear" | "some_uncertain" | "illegible" = "clear") => ({ text, legibility });

describe("combineReadings: one reading", () => {
  it("an answer no reader returned is not found, not blank", () => {
    expect(combineReadings(undefined, undefined)).toEqual({ main: "", alt: "", status: "not_found" });
  });
  it("single reading statuses", () => {
    expect(combineReadings(c("9 J")).status).toBe("single");
    expect(combineReadings(c("[?] J")).status).toBe("unclear");
    expect(combineReadings(c("9 J", "some_uncertain")).status).toBe("unclear");
    expect(combineReadings(c("x", "illegible")).status).toBe("illegible");
  });
  it("a question the second reader left out keeps the first reading as a single reading", () => {
    expect(combineReadings(c("It evaporates."), null)).toEqual({ main: "It evaporates.", alt: "", status: "single" });
  });
});

describe("combineReadings: a first reading and the check of it", () => {
  it("an invisible answer area is not found even if a reader returned text", () => {
    expect(combineReadings({ ...c("hallucinated"), answerAreaVisible: false }, c(""))).toEqual({ main: "", alt: "", status: "not_found" });
  });
  it("a check that is sure and says the same agrees", () => {
    expect(combineReadings(c(""), c(""))).toEqual({ main: "", alt: "", status: "agree" });
    expect(combineReadings(c("Ek = 0.5 x 2 x 3^2 = 9 J"), c("Ek = 0.5 x 2 x 3^2 = 9 J"))).toEqual({ main: "Ek = 0.5 x 2 x 3^2 = 9 J", alt: "", status: "agree" });
  });
  it("the check's text is the one kept, with the first reading beside it when they differ", () => {
    expect(combineReadings(c("the particals move farter", "some_uncertain"), c("the particals move faster"))).toEqual({ main: "the particals move faster", alt: "", status: "agree" });
    expect(combineReadings(c("36000 J"), c("360 000 J"))).toEqual({ main: "360 000 J", alt: "36000 J", status: "differ" });
    expect(combineReadings(c("hcat"), c("heat"))).toEqual({ main: "heat", alt: "hcat", status: "differ" });
  });
  it("a check that confirms a reading the first reader doubted clears the doubt", () => {
    expect(combineReadings(c("the ice melts", "some_uncertain"), c("the ice melts")).status).toBe("agree");
  });
  it("a check that is still unsure leaves the answer unclear, with the first reading beside it", () => {
    expect(combineReadings(c("density = [7/1] g"), c("density = [7/1] g")).status).toBe("unclear");
    expect(combineReadings(c("the ice melts"), c("the ice melts.", "some_uncertain"))).toEqual({ main: "the ice melts.", alt: "the ice melts", status: "unclear" });
  });
  it("an [a/b] first reading settled by the check is a changed number", () => {
    const r = combineReadings(c("[7/1]2 N"), c("72 N"));
    expect(r).toEqual({ main: "72 N", alt: "[7/1]2 N", status: "differ" });
  });
  it("one blank and one not differ", () => {
    expect(combineReadings(c(""), c("refraction")).status).toBe("differ");
    expect(combineReadings(c("1\n2"), c("")).status).toBe("differ");
  });
  it("the check decides whether an answer can be read at all", () => {
    expect(combineReadings(c("abc"), c("abc", "illegible")).status).toBe("illegible");
    expect(combineReadings(c("a[?] b[?]", "illegible"), c("a small slope")).status).toBe("differ");
  });
  it("a full stop one reader copied and the other left out is not a disagreement", () => {
    expect(combineReadings(c("gas."), c("gas"))).toEqual({ main: "gas", alt: "", status: "agree" });
    expect(combineReadings(c("Liquid."), c("Liquid .")).status).toBe("agree");
    expect(combineReadings(c("It's too expensive."), c("Its too expensive")).status).toBe("agree");
  });
  it("a decimal point still matters", () => {
    expect(combineReadings(c("2.5 m"), c("25 m")).status).toBe("differ");
    expect(combineReadings(c("0.5 A"), c("0.6 A")).status).toBe("differ");
    expect(combineReadings(c("3.5 N"), c("3 5 N")).status).toBe("differ");
  });
  it("a changed operator is a disagreement although the words and numbers are the same", () => {
    expect(combineReadings(c("12 × 4 = 48"), c("12 ÷ 4 = 48")).status).toBe("differ");
    expect(combineReadings(c("12 x 4 = 48"), c("12 × 4 = 48")).status).toBe("agree");
  });
  it("the printed label or unit round a number is not a disagreement", () => {
    expect(combineReadings(c("current = 250 A"), c("250")).status).toBe("agree");
    expect(combineReadings(c("-40"), c("-40 J")).status).toBe("agree");
    expect(combineReadings(c("speed of the car = 12 m/s"), c("12 m/s")).status).toBe("agree");
  });
  it("a different unit is", () => {
    expect(combineReadings(c("9 J"), c("9 N")).status).toBe("differ");
  });
});

describe("helpers", () => {
  it("numbersOf joins digit groups and sorts", () => {
    expect(numbersOf("360 000 and 2.5")).toBe(numbersOf("2.5 then 360,000"));
  });
  it("similarity edge cases", () => {
    expect(similarity("", "")).toBe(1);
    expect(similarity("", "a")).toBe(0);
  });
  it("operatorsOf reads x, * and / between numbers as × and ÷, and ignores hyphens in prose", () => {
    expect(operatorsOf("3 x 4")).toBe(operatorsOf("3 × 4"));
    expect(operatorsOf("3*4")).toBe("×");
    expect(operatorsOf("8/2 = 4")).toBe("÷");
    expect(operatorsOf("9 - 2 + 1")).toBe("+−");
    expect(operatorsOf("- the car stops\n- a well-known effect, x-rays")).toBe("");
    expect(operatorsOf("-40")).toBe("");
  });
  it("readingChanged compares prose by its words", () => {
    expect(readingChanged("the bulb gets brighter", "the bulb gets brighter.")).toBe(false);
    expect(readingChanged("the bulb gets brighter", "it is made of copper")).toBe(true);
    expect(readingChanged("it speeds up", "it does not speed up at all")).toBe(true);
  });
  it("isUnsure is the reader's own doubt or a marked word", () => {
    expect(isUnsure(c("gas"))).toBe(false);
    expect(isUnsure(c("gas", "some_uncertain"))).toBe(true);
    expect(isUnsure(c("[gas/gap]"))).toBe(true);
    expect(isUnsure(c("a [?] force"))).toBe(true);
  });
});
