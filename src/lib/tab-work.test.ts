import { beforeEach, describe, expect, it, vi } from "vitest";
import { leaveWarning, resetTabWork, startTabWork, subscribeTabWork, tabTask, tabTasks, taskLine, withTabWork } from "./tab-work";

beforeEach(() => resetTabWork());

describe("work that runs in this tab", () => {
  it("is listed from when it starts until it ends, with where it has got to", () => {
    const task = startTabWork("sort:u1", "Sorting pages");
    expect(tabTasks().map((t) => t.id)).toEqual(["sort:u1"]);
    task.report("Page 14 of 80", 13, 80);
    expect(tabTask("sort:u1")).toMatchObject({ label: "Sorting pages", detail: "Page 14 of 80", done: 13, total: 80 });
    task.end();
    expect(tabTasks()).toEqual([]);
    expect(tabTask("sort:u1")).toBeNull();
  });

  it("tells whoever is listening about every change, and gives the same list until one happens", () => {
    const heard = vi.fn();
    const stop = subscribeTabWork(heard);
    const before = tabTasks();
    expect(tabTasks()).toBe(before);
    const task = startTabWork("upload:a", "Uploading scans");
    task.report("2 of 5");
    task.end();
    expect(heard).toHaveBeenCalledTimes(3);
    stop();
    startTabWork("upload:a", "Uploading scans");
    expect(heard).toHaveBeenCalledTimes(3);
  });

  it("is ended when the work fails as well as when it finishes", async () => {
    await expect(withTabWork("print:a", "Making the print file", async () => { throw new Error("no"); })).rejects.toThrow("no");
    expect(tabTasks()).toEqual([]);
    await expect(withTabWork("print:a", "Making the print file", async (task) => { task.report("Paper 3 of 30"); return tabTask("print:a")!.detail; })).resolves.toBe("Paper 3 of 30");
    expect(tabTasks()).toEqual([]);
  });

  it("lets a second start of the same work take over, so the first can no longer end it", () => {
    const first = startTabWork("confirm:a", "Confirming the split");
    const second = startTabWork("confirm:a", "Confirming the split");
    expect(tabTasks()).toHaveLength(1);
    first.report("stale");
    first.end();
    expect(tabTask("confirm:a")).toMatchObject({ detail: "" });
    second.end();
    expect(tabTasks()).toEqual([]);
  });

  it("keeps several pieces of work apart", () => {
    const a = startTabWork("sort:u1", "Sorting pages");
    startTabWork("sort:u2", "Sorting pages");
    a.end();
    expect(tabTasks().map((t) => t.id)).toEqual(["sort:u2"]);
  });

  it("puts the work and where it has got to on one line", () => {
    expect(taskLine({ label: "Sorting pages", detail: "Page 14 of 80" })).toBe("Sorting pages: page 14 of 80");
    expect(taskLine({ label: "Making the print file", detail: "" })).toBe("Making the print file");
  });

  it("says what would be lost by leaving", () => {
    expect(leaveWarning([{ label: "Sorting pages" }])).toBe("Still running in this tab: sorting pages. It stops if you close this tab, refresh it or sign out, and has to be started again.");
    expect(leaveWarning([{ label: "Uploading scans" }, { label: "Sorting pages" }, { label: "Sorting pages" }])).toContain("uploading scans and sorting pages.");
  });
});
