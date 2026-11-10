import { describe, expect, it, vi } from "vitest";
import { JobCancelledError, watchCancellation } from "./cancellation";

describe("expansion cancellation", () => {
  it("never starts an already cancelled job", async () => {
    const watcher = await watchCancellation(async () => "cancelled");
    expect(watcher.signal.aborted).toBe(true);
    expect(watcher.signal.reason).toBeInstanceOf(JobCancelledError);
    watcher.dispose();
  });
  it("aborts an in-flight expansion after Stop", async () => {
    vi.useFakeTimers();
    let status = "running";
    const watcher = await watchCancellation(async () => status, 1000);
    expect(watcher.signal.aborted).toBe(false);
    status = "cancelled";
    await vi.advanceTimersByTimeAsync(1000);
    expect(watcher.signal.aborted).toBe(true);
    watcher.dispose();
    vi.useRealTimers();
  });
});