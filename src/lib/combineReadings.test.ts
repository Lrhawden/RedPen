import { describe, expect, it } from "vitest";
import { combineReadings, numbersOf, similarity } from "./combineReadings";

const c = (text: string, legibility: "clear" | "some_uncertain" | "illegible" = "clear") => ({ text, legibility });

describe("combineReadings", () => {
  it("omitted answers from both readers are not found, not blank", () => {
    expect(combineReadings(undefined, undefined)).toEqual({ main: "", alt: "", status: "not_found" });
  });
  it("an invisible answer area is not found even if the reader returned text", () => {
    expect(combineReadings({ ...c("hallucinated"), answerAreaVisible: false }, c(""))).toEqual({ main: "", alt: "", status: "not_found" });
  });
  it("explicit blank answers from both readers agree", () => {
    expect(combineReadings(c(""), c(""))).toEqual({ main: "", alt: "", status: "agree" });
  });
  it("identical readings agree", () => {
    expect(combineReadings(c("Ek = 0.5 x 2 x 3^2 = 9 J"), c("Ek = 0.5 x 2 x 3^2 = 9 J"))).toEqual({ main: "Ek = 0.5 x 2 x 3^2 = 9 J", alt: "", status: "agree" });
  });
  it('"36000" vs "360 000" differ', () => {
    const r = combineReadings(c("36000 J"), c("360 000 J"));
    expect(r.status).toBe("differ");
    expect(r.alt).toBe("360 000 J");
  });
  it("an [a/b] reading is unclear and prefers the reading without it", () => {
    const r = combineReadings(c("[7/1]2 N"), c("72 N"));
    expect(["unclear", "differ"]).toContain(r.status);
    expect(r.main).toBe("72 N");
    expect(combineReadings(c("density = [7/1] g"), c("density = [7/1] g")).status).toBe("unclear");
  });
  it("one blank and one not differ", () => {
    expect(combineReadings(c(""), c("refraction")).status).toBe("differ");
  });
  it("either illegible wins", () => {
    expect(combineReadings(c("abc"), c("abc", "illegible")).status).toBe("illegible");
  });
  it("single reading statuses", () => {
    expect(combineReadings(c("9 J")).status).toBe("single");
    expect(combineReadings(c("[?] J")).status).toBe("unclear");
    expect(combineReadings(c("x", "illegible")).status).toBe("illegible");
  });
  it("a full stop one reader copied and the other left out is not a disagreement", () => {
    expect(combineReadings(c("gas."), c("gas"))).toEqual({ main: "gas.", alt: "", status: "agree" });
    expect(combineReadings(c("Liquid."), c("Liquid .")).status).toBe("agree");
    expect(combineReadings(c("It's too expensive."), c("Its too expensive")).status).toBe("agree");
  });
  it("a decimal point still matters", () => {
    expect(combineReadings(c("2.5 m"), c("25 m")).status).toBe("differ");
    expect(combineReadings(c("0.5 A"), c("0.6 A")).status).toBe("differ");
    expect(combineReadings(c("3.5 N"), c("3 5 N")).status).toBe("differ");
  });
  it("ties keep Reader A as main", () => {
    expect(combineReadings(c("speed"), c("speed.")).main).toBe("speed");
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
});
