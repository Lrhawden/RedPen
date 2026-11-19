import { afterEach, describe, expect, it } from "vitest";
import { cleanup, render, screen } from "@testing-library/react";
import { TabWorkBar } from "./TabWorkBar";

afterEach(cleanup);
const task = (id: string, label: string, detail: string, done: number | null = null, total: number | null = null) => ({ id, label, detail, done, total, startedAt: 0 });

describe("the bar for work running in this tab", () => {
  it("is not there when nothing is running", () => {
    const { container } = render(<TabWorkBar tasks={[]} />);
    expect(container.textContent).toBe("");
  });
  it("says what is running, where it has got to, and to keep the tab open", () => {
    render(<TabWorkBar tasks={[task("sort:u", "Sorting pages", "Page 14"), task("upload:a", "Uploading scans", "File 2 of 5", 1, 5)]} />);
    expect(screen.getByText("Sorting pages: page 14")).toBeTruthy();
    expect(screen.getByText("Uploading scans: file 2 of 5")).toBeTruthy();
    expect(screen.getByText("Keep this tab open until these finish.")).toBeTruthy();
    expect(screen.getByRole("status").textContent).toContain("Closing or refreshing this tab stops the work.");
    // A bar only where the total is known.
    expect(screen.getAllByRole("progressbar")).toHaveLength(1);
  });
});
