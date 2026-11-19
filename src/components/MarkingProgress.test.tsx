import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import type { ProgressJob } from "@/lib/marking-progress";

const kick = vi.fn(async () => ({}));
const retry = vi.fn(async (_: { data: { scriptId: string } }) => ({}));
vi.mock("@tanstack/react-start", () => ({ useServerFn: (fn: unknown) => fn }));
vi.mock("@/lib/jobs.functions", () => ({ kickWorker: () => kick(), retryScript: (a: { data: { scriptId: string } }) => retry(a) }));
vi.mock("sonner", () => ({ toast: { success: vi.fn(), error: vi.fn() } }));

import { MarkingProgress } from "./MarkingProgress";

const at = (secondsAgo: number) => new Date(Date.now() - secondsAgo * 1000).toISOString();
const job = (script_id: string, kind: string, status: string, secondsAgo: number): ProgressJob => ({ script_id, kind, status, created_at: at(900), updated_at: at(secondsAgo), locked_at: null, run_after: at(secondsAgo), attempts: 0 });
const script = (id: string, status: string, needs_review_count = 0) => ({ id, status, needs_review_count });
const show = (scripts: ReturnType<typeof script>[], jobs: ProgressJob[], onChanged = vi.fn()) => render(<MarkingProgress scripts={scripts} jobs={jobs} onChanged={onChanged} />);

beforeEach(() => { kick.mockClear(); retry.mockClear(); });
afterEach(() => { cleanup(); document.title = ""; });

describe("the marking progress panel", () => {
  it("says how far a class has got, that it is still moving, and that the page need not stay open", () => {
    show([script("a", "marked"), script("b", "marking"), script("c", "reading"), script("d", "pending")],
      [job("c", "read_page", "done", 4), job("c", "read_page", "queued", 60), job("b", "mark_script", "running", 20)]);
    expect(screen.getByRole("heading").textContent).toBe("Reading and marking 4 papers");
    expect(screen.getByText(/1 of 4 finished/)).toBeTruthy();
    expect(screen.getByText(/1 being read · 1 being marked · 1 waiting its turn · 1 of 2 pages read/)).toBeTruthy();
    expect(screen.getByText("Working")).toBeTruthy();
    expect(screen.getByText(/last step \d+ seconds ago|last step just now/)).toBeTruthy();
    expect(screen.getByText(/You can close this page or shut your laptop/)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("puts the progress in the browser tab's title while a class is being marked, and takes it out afterwards", () => {
    document.title = "Assessment";
    const view = show([script("a", "marked"), script("b", "marking")], [job("b", "mark_script", "running", 5)]);
    expect(document.title).toBe("75% marked · Assessment");
    view.unmount();
    expect(document.title).toBe("Assessment");
  });

  it("says so when nothing has moved for three minutes, and offers a nudge", async () => {
    const changed = vi.fn();
    show([script("a", "reading"), script("b", "pending")], [job("a", "read_page", "queued", 200)], changed);
    expect(screen.getByRole("heading").textContent).toBe("Nothing has moved for 3 minutes");
    fireEvent.click(screen.getByRole("button", { name: "Nudge the marking service" }));
    await waitFor(() => expect(screen.getByText(/Nudge sent/)).toBeTruthy());
    expect(kick).toHaveBeenCalledTimes(1);
    expect(changed).toHaveBeenCalled();
  });

  it("says a failed step will be tried again, and asks nothing of the teacher", () => {
    const later = new Date(Date.now() + 120_000).toISOString();
    show([script("a", "reading")], [{ ...job("a", "read_page", "queued", 300), attempts: 1, run_after: later }]);
    expect(screen.getByText(/will be tried again at \d\d:\d\d\. You don't need to do anything\./)).toBeTruthy();
    expect(screen.queryByRole("button")).toBeNull();
  });

  it("stops at papers with a problem and tries only those again", async () => {
    show([script("a", "marked", 3), script("b", "error"), script("c", "error")], [job("a", "feedback", "done", 600)]);
    expect(screen.getByRole("heading").textContent).toBe("2 papers stopped with a problem");
    expect(screen.getByText(/1 of 3 are marked\. Nothing is running now/)).toBeTruthy();
    fireEvent.click(screen.getByRole("button", { name: "Try the 2 papers with a problem again" }));
    await waitFor(() => expect(retry).toHaveBeenCalledTimes(2));
    expect(retry.mock.calls.map((c) => c[0].data.scriptId).sort()).toEqual(["b", "c"]);
  });

  it("offers the retry while the rest of the class is still being marked", () => {
    show([script("a", "marking"), script("b", "error")], [job("a", "mark_script", "running", 5)]);
    expect(screen.getByRole("heading").textContent).toBe("Reading and marking 2 papers");
    expect(screen.getByText(/1 stopped with a problem/)).toBeTruthy();
    expect(screen.getByRole("button", { name: "Try the 1 paper with a problem again" })).toBeTruthy();
  });

  it("says when everything was finished and how much there is to check", () => {
    show([script("a", "marked", 2), script("b", "reviewed", 1)], [job("a", "feedback", "done", 600), job("b", "feedback", "done", 300)]);
    expect(screen.getByRole("heading").textContent).toBe("All 2 papers are marked");
    expect(screen.getByText(/Finished at \d\d:\d\d/)).toBeTruthy();
    expect(screen.getByText(/Nothing is running now\. 3 answers are flagged for you to check\./)).toBeTruthy();
  });

  it("shows nothing before there are any papers", () => {
    const { container } = show([], []);
    expect(container.textContent).toBe("");
  });
});
