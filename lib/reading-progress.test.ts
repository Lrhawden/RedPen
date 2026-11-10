import { describe, expect, it } from "vitest";
import { readingProgress } from "./reading-progress";

const now = Date.parse("2026-11-09T07:20:00Z");
const job = (status: string, updated_at: string, locked_at: string | null = null) => ({ script_id: "s1", status, updated_at, locked_at });

describe("reading progress", () => {
  it("shows the first unfinished page out of all reading jobs", () => {
    const jobs = [job("done", "2026-11-09T07:19:50Z"), job("running", "2026-11-09T07:19:55Z", "2026-11-09T07:19:55Z"), job("queued", "2026-11-09T07:19:40Z")];
    expect(readingProgress(jobs, "s1", now)).toEqual({ done: 1, total: 3, page: 2, stalled: false });
  });
  it("flags no activity for three minutes", () => {
    expect(readingProgress([job("queued", "2026-11-09T07:16:59Z")], "s1", now).stalled).toBe(true);
  });
  it("does not flag activity inside three minutes", () => {
    expect(readingProgress([job("queued", "2026-11-09T07:17:01Z")], "s1", now).stalled).toBe(false);
  });
  it("flags a script with no reading jobs", () => {
    expect(readingProgress([], "s1", now)).toEqual({ done: 0, total: 0, page: 0, stalled: true });
  });
});
