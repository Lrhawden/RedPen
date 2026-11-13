import { describe, expect, it } from "vitest";
import { guessPagesPerStudent, nameScore, pageRuns, suggestStudent } from "./name-sort";

const cls = [
  { id: "1", first_name: "Cara", last_name: "Hughes" },
  { id: "2", first_name: "Phoebe", last_name: "Carter" },
  { id: "3", first_name: "Oliver", last_name: "Smith" },
  { id: "4", first_name: "Oliver", last_name: "Stone" },
  { id: "5", first_name: "Zoë", last_name: "O'Neill" },
];

describe("cutting scans into one run per student", () => {
  it("cuts pages into runs of the paper's length, the last one shorter", () => {
    expect(pageRuns([1, 2, 3, 4, 5, 6, 7], 3)).toEqual([[1, 2, 3], [4, 5, 6], [7]]);
  });
  it("starts from the paper's page count, else shares the pages among students with no scan", () => {
    expect(guessPagesPerStudent(10, 40, 4)).toBe(10);
    expect(guessPagesPerStudent(null, 40, 4)).toBe(10);
    expect(guessPagesPerStudent(null, 7, 0)).toBe(7);
  });
});

describe("matching a written name to the class list", () => {
  it("matches full names, swapped order, accents and apostrophes", () => {
    expect(suggestStudent("Cara Hughes", cls)?.id).toBe("1");
    expect(suggestStudent("hughes cara", cls)?.id).toBe("1");
    expect(suggestStudent("Zoe ONeill", cls)?.id).toBe("5");
  });
  it("matches a first name with the surname's initial", () => {
    expect(suggestStudent("Phoebe C", cls)?.id).toBe("2");
    expect(suggestStudent("Cara H.", cls)?.id).toBe("1");
  });
  it("forgives a small misreading", () => {
    expect(suggestStudent("Pheobe Carter", cls)?.id).toBe("2");
  });
  it("refuses to choose between two students who fit nearly as well", () => {
    expect(suggestStudent("Oliver", cls)).toBeNull();
    expect(suggestStudent("Oliver S", cls)).toBeNull();
  });
  it("suggests no one for a name that is not in the class", () => {
    expect(suggestStudent("Max Power", cls)).toBeNull();
    expect(suggestStudent("", cls)).toBeNull();
  });
  it("scores a first name alone below a full name", () => {
    expect(nameScore("Cara", cls[0]!)).toBeLessThan(nameScore("Cara Hughes", cls[0]!));
  });
});
