import { describe, expect, it } from "vitest";
import { CONFIRM_RUNNING_MESSAGE, confirmRunning, oneConfirmAtATime } from "./confirm-lock";

/** A piece of work that finishes only when told to, like a confirmation still running in the tab. */
function pending<T>(value: T) {
  let finish!: () => void;
  const done = new Promise<T>((resolve) => { finish = () => resolve(value); });
  return { work: () => done, finish };
}

describe("one split confirmation at a time", () => {
  it("refuses a second confirmation of the same test while the first is running, and runs nothing", async () => {
    const first = pending("first");
    const running = oneConfirmAtATime("test-1", first.work);
    expect(confirmRunning("test-1")).toBe(true);
    let started = false;
    await expect(oneConfirmAtATime("test-1", async () => { started = true; })).rejects.toThrow(CONFIRM_RUNNING_MESSAGE);
    expect(started).toBe(false);
    first.finish();
    expect(await running).toBe("first");
  });

  it("lets another test be confirmed meanwhile", async () => {
    const first = pending("first");
    const running = oneConfirmAtATime("test-1", first.work);
    expect(await oneConfirmAtATime("test-2", async () => "second")).toBe("second");
    first.finish();
    await running;
  });

  it("allows a new confirmation once the first has finished, or failed", async () => {
    expect(await oneConfirmAtATime("test-1", async () => 1)).toBe(1);
    await expect(oneConfirmAtATime("test-1", async () => { throw new Error("Couldn't save a crop."); })).rejects.toThrow("Couldn't save a crop.");
    expect(confirmRunning("test-1")).toBe(false);
    expect(await oneConfirmAtATime("test-1", async () => 2)).toBe(2);
  });
});
