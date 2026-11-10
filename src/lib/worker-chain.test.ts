import { describe, expect, it } from "vitest";
import { MAX_CHAIN_DEPTH, shouldChain, shouldWaitForRetry, simulateDrain, workerLeaseSeconds } from "./worker-chain";

describe("worker lease", () => {
  it("expires 20 seconds after the 280-second caller deadline", () => {
    expect(workerLeaseSeconds(280_000)).toBe(300);
  });
});

const base = { timedOut: true, blocked: false, paused: false, readyRemaining: 5, depth: 0 };
describe("shouldChain", () => {
  it("chains when the time budget ran out with ready jobs", () => expect(shouldChain(base)).toBe(true));
  it("does not chain when nothing is ready", () => expect(shouldChain({ ...base, readyRemaining: 0 })).toBe(false));
  it("chains for a retry due soon even before the claim deadline", () => expect(shouldChain({ ...base, timedOut: false, readyRemaining: 0, dueSoon: 1 })).toBe(true));
  it("does not chain when the run ended early (queue empty)", () => expect(shouldChain({ ...base, timedOut: false })).toBe(false));
  it("does not chain when AI is blocked or paused", () => {
    expect(shouldChain({ ...base, blocked: true })).toBe(false);
    expect(shouldChain({ ...base, paused: true })).toBe(false);
  });
  it("stops at the hop budget", () => expect(shouldChain({ ...base, depth: MAX_CHAIN_DEPTH })).toBe(false));
});

describe("retry wake-up timing", () => {
  it("waits for a retry due inside the 45-second claiming window", () => expect(shouldWaitForRetry(0, 45_000, 30_000)).toBe(true));
  it("chains instead when a retry is due after claiming closes", () => expect(shouldWaitForRetry(0, 45_000, 60_000)).toBe(false));
  it("does not wait beyond 90 seconds", () => expect(shouldWaitForRetry(0, 200_000, 90_001)).toBe(false));
  it("claims a job already due", () => expect(shouldWaitForRetry(0, 45_000, 0)).toBe(false));
});

describe("simulateDrain: 300 jobs", () => {
  const o = { jobs: 300, jobSeconds: 20, concurrency: 4, budgetS: 100, batch: 8, backstopS: 600 };
  it("chaining drains far faster than the 10-minute backstop", () => {
    const chained = simulateDrain({ ...o, chain: true });
    const backstop = simulateDrain({ ...o, chain: false });
    expect(chained.runs).toBe(13);
    expect(chained.seconds).toBe(1524);
    expect(backstop.seconds).toBe(7260);
  });
});
