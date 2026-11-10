import { describe, expect, it } from "vitest";
import { NO_READING_JOBS_MESSAGE, partitionScriptsByReadingJobs } from "./split-status";

describe("scripts after split confirmation", () => {
  it("a script with no reading job is an error, not left waiting to be read", () => {
    expect(partitionScriptsByReadingJobs(["s1", "s2"], [{ scriptId: "s1" }])).toEqual({ reading: ["s1"], error: ["s2"] });
  });
  it("every script with at least one page to read goes to reading", () => {
    expect(partitionScriptsByReadingJobs(["s1", "s2"], [{ scriptId: "s2" }, { scriptId: "s1" }, { scriptId: "s1" }])).toEqual({ reading: ["s1", "s2"], error: [] });
  });
  it("tells the teacher how to recover", () => {
    expect(NO_READING_JOBS_MESSAGE).toBe("No numbered pages found. Check the page numbers and confirm again.");
  });
});
