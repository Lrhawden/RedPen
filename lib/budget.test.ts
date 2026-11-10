import { describe, expect, it } from "vitest";
import { budgetLevel, monthStartUtc } from "./budget";

describe("monthly budget guard", () => {
  it("warns at exactly 80%", () => expect(budgetLevel(80, 100)).toBe("warning"));
  it("stops at exactly 100%", () => expect(budgetLevel(100, 100)).toBe("stopped"));
  it("allows work below 80%", () => expect(budgetLevel(79.99, 100)).toBe("ok"));
  it("reserves the estimated class set against the limit", () => {
    expect(budgetLevel(70, 100, 10)).toBe("warning");
    expect(budgetLevel(70, 100, 30)).toBe("stopped");
  });
  it("allows unlimited accounts", () => expect(budgetLevel(100000, null)).toBe("ok"));
  it("uses the UTC calendar month", () => expect(monthStartUtc(new Date("2026-11-09T15:00:00Z"))).toBe("2026-11-01T00:00:00.000Z"));
});
