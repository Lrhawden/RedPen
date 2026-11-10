import { describe, expect, it } from "vitest";
import { isExpired } from "./retention";

const now = Date.parse("2026-11-06T03:00:00Z");
const ago = (d: number) => new Date(now - d * 86_400_000).toISOString();

describe("retention (backdated rows)", () => {
  it("keeps scans younger than the teacher's retention period", () => expect(isExpired(ago(89), 90, null, now)).toBe(false));
  it("deletes scans older than the retention period", () => expect(isExpired(ago(91), 90, null, now)).toBe(true));
  it("honours a shorter teacher setting", () => expect(isExpired(ago(8), 7, null, now)).toBe(true));
  it("defaults to 90 days", () => { expect(isExpired(ago(89), null, null, now)).toBe(false); expect(isExpired(ago(91), 0, null, now)).toBe(true); });
  it("deletes 30 days after archive even if within retention", () => {
    expect(isExpired(ago(40), 365, ago(31), now)).toBe(true);
    expect(isExpired(ago(40), 365, ago(29), now)).toBe(false);
  });
  it("whichever is sooner: retention wins if it expires first", () => expect(isExpired(ago(10), 7, ago(1), now)).toBe(true));
});
