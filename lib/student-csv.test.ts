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
});
