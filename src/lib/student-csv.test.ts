import { describe, it, expect } from "vitest";
import { parseStudents } from "./student-csv";

describe("parseStudents", () => {
  it("detects and skips a header row", () => {
    const r = parseStudents("First name,Last name,Candidate number\nAmy,Khan,1234");
    expect(r.headerDetected).toBe(true);
    expect(r.rows).toHaveLength(1);
    expect(r.rows[0]).toMatchObject({ first_name: "Amy", last_name: "Khan", candidate_number: "1234" });
  });
  it("treats a data first row as data", () => {
    const r = parseStudents("Amy,Khan\nBen,Ode");
    expect(r.headerDetected).toBe(false);
    expect(r.rows).toHaveLength(2);
  });
  it("flags duplicates within the paste and against the class", () => {
    const r = parseStudents("Amy,Khan\namy,khan\nBen,Ode", ["ben|ode"]);
    expect(r.rows.map((x) => x.duplicate)).toEqual([false, true, true]);
  });
  it("splits tab-pasted columns and single full-name cells", () => {
    const r = parseStudents("Amy\tKhan\t42\nMary Jane Watson");
    expect(r.rows[0]?.candidate_number).toBe("42");
    expect(r.rows[1]).toMatchObject({ first_name: "Mary Jane", last_name: "Watson" });
  });
  it("reports missing last name", () => {
    expect(parseStudents("Amy,").rows[0]?.error).toBe("Last name missing");
  });
  it("reads an optional reading age column", () => {
    const r = parseStudents("Amy,Khan,4021,9y 6m\nBen,Ode,4022,");
    expect(r.rows[0]).toMatchObject({ candidate_number: "4021", reading_age: 9.5 });
    expect(r.rows[1]?.reading_age).toBeNull();
  });
  it("takes a third column as a reading age only when it is written like one", () => {
    expect(parseStudents("Amy,Khan,10.5").rows[0]).toMatchObject({ candidate_number: null, reading_age: 10.5 });
    expect(parseStudents("Amy,Khan,12").rows[0]).toMatchObject({ candidate_number: "12", reading_age: null });
  });
  it("follows a header row's column order", () => {
    const r = parseStudents("Surname,Forename,Reading age\nKhan,Amy,8:06");
    expect(r.rows[0]).toMatchObject({ first_name: "Amy", last_name: "Khan", candidate_number: null, reading_age: 8.5 });
  });
  it("reports a reading age it cannot read", () => {
    expect(parseStudents("First,Last,Reading age\nAmy,Khan,soon").rows[0]?.error).toMatch(/Reading age/);
  });
});
