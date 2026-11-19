import { describe, expect, it } from "vitest";
import { agoText, classProgress, leftText, listStatus, remainingMs, scriptFraction, STALL_MS, stepsText, type ProgressJob } from "./marking-progress";

const NOW = Date.parse("2026-11-19T10:00:00Z");
const at = (secondsAgo: number) => new Date(NOW - secondsAgo * 1000).toISOString();
const job = (script_id: string, kind: string, status: string, secondsAgo: number, extra: Partial<ProgressJob> = {}): ProgressJob => ({ script_id, kind, status, created_at: at(900), updated_at: at(secondsAgo), locked_at: null, run_after: at(secondsAgo), attempts: 0, ...extra });
const script = (id: string, status: string | null) => ({ id, status });

describe("how far through one paper is", () => {
  it("fills the first half as its pages are read", () => {
    expect(scriptFraction("pending")).toBe(0);
    expect(scriptFraction("reading", 0, 8)).toBe(0);
    expect(scriptFraction("reading", 4, 8)).toBe(0.25);
    expect(scriptFraction("reading", 8, 8)).toBe(0.5);
    expect(scriptFraction("reading")).toBe(0);
  });
  it("moves on through marking, settling and feedback to finished", () => {
    expect(["marking", "refereeing", "feedback", "marked", "reviewed"].map((s) => scriptFraction(s))).toEqual([0.5, 0.8, 0.9, 1, 1]);
  });
});

describe("how far a class has got", () => {
  it("counts the papers at each step and averages how far through they are", () => {
    const p = classProgress(
      [script("a", "marked"), script("b", "marking"), script("c", "reading"), script("d", "pending")],
      [job("c", "read_page", "done", 5), job("c", "read_page", "running", 3), job("c", "read_page", "queued", 60), job("c", "read_page", "queued", 60), job("b", "mark_script", "running", 10)],
      NOW,
    );
    expect(p).toMatchObject({ state: "working", total: 4, finished: 1, busy: 3, reading: 1, marking: 1, waiting: 1, problems: 0, pagesRead: 1, pages: 4 });
    expect(p.fraction).toBeCloseTo((1 + 0.5 + 0.125 + 0) / 4);
    expect(p.quietFor).toBe(3000);
  });

  it("is finished when every paper is marked, and remembers when the last step ended", () => {
    const p = classProgress([script("a", "marked"), script("b", "reviewed")], [job("a", "feedback", "done", 600), job("b", "feedback", "done", 300)], NOW);
    expect(p).toMatchObject({ state: "done", finished: 2, busy: 0, fraction: 1 });
    expect(p.lastActivity).toBe(NOW - 300_000);
  });

  it("calls a class stalled when nothing has moved for three minutes with work still to do", () => {
    const scripts = [script("a", "reading"), script("b", "pending")];
    expect(classProgress(scripts, [job("a", "read_page", "queued", 170)], NOW).state).toBe("working");
    expect(classProgress(scripts, [job("a", "read_page", "queued", 200)], NOW).state).toBe("stalled");
  });

  it("counts a job being picked up as movement", () => {
    const p = classProgress([script("a", "marking")], [job("a", "mark_script", "running", 400, { locked_at: at(20) })], NOW);
    expect(p.state).toBe("working");
    expect(p.quietFor).toBe(20_000);
  });

  it("notices papers that never start: a class with no jobs is stalled once it has been watched for three minutes", () => {
    const scripts = [script("a", "pending")];
    expect(classProgress(scripts, [], NOW, NOW - 10_000).state).toBe("working");
    expect(classProgress(scripts, [], NOW, NOW - STALL_MS).state).toBe("stalled");
  });

  it("says a failed step is waiting to be tried again and is not stalled meanwhile", () => {
    const later = new Date(NOW + 60_000).toISOString();
    const p = classProgress([script("a", "reading")], [job("a", "read_page", "queued", 400, { attempts: 1, run_after: later })], NOW);
    expect(p.state).toBe("retrying");
    expect(p.retryAt).toBe(NOW + 60_000);
    // Another job in hand means the class is still working, whatever is waiting for its second try.
    expect(classProgress([script("a", "reading")], [job("a", "read_page", "queued", 400, { attempts: 1, run_after: later }), job("a", "read_page", "running", 4)], NOW).state).toBe("working");
  });

  it("stops at a problem only when nothing is still being worked on, and leaves stopped papers out of the bar", () => {
    const stopped = classProgress([script("a", "marked"), script("b", "error")], [], NOW);
    expect(stopped).toMatchObject({ state: "problem", problems: 1, finished: 1, fraction: 1 });
    expect(classProgress([script("a", "marking"), script("b", "error")], [job("a", "mark_script", "running", 5)], NOW)).toMatchObject({ state: "working", problems: 1 });
  });

  it("counts only the jobs of a paper's present run, so one being read again does not start half done", () => {
    const again = { id: "a", status: "reading", run_started_at: at(60) };
    const p = classProgress([again], [job("a", "read_page", "done", 3000, { created_at: at(3600) }), job("a", "read_page", "done", 3000, { created_at: at(3600) }), job("a", "read_page", "done", 5, { created_at: at(50) }), job("a", "read_page", "queued", 50, { created_at: at(50) })], NOW);
    expect(p).toMatchObject({ pagesRead: 1, pages: 2, quietFor: 5000 });
    expect(p.fraction).toBeCloseTo(0.25);
  });

  it("ignores another class's jobs, and has nothing to say with no papers", () => {
    expect(classProgress([script("a", "marking")], [job("z", "mark_script", "done", 1), job("a", "mark_script", "running", 30)], NOW).quietFor).toBe(30_000);
    expect(classProgress([], [], NOW).state).toBe("empty");
  });
});

describe("how long is left", () => {
  it("is worked out from the pace seen over the last few minutes", () => {
    expect(remainingMs([{ at: NOW - 120_000, fraction: 0.2 }, { at: NOW, fraction: 0.4 }], NOW)).toBeCloseTo(360_000);
  });
  it("is not guessed before enough has been seen, or when nothing has moved", () => {
    expect(remainingMs([], NOW)).toBeNull();
    expect(remainingMs([{ at: NOW - 20_000, fraction: 0.2 }, { at: NOW, fraction: 0.4 }], NOW)).toBeNull();
    expect(remainingMs([{ at: NOW - 120_000, fraction: 0.4 }, { at: NOW, fraction: 0.41 }], NOW)).toBeNull();
  });
  it("forgets a slow start", () => {
    const samples = [{ at: NOW - 600_000, fraction: 0 }, { at: NOW - 120_000, fraction: 0.5 }, { at: NOW, fraction: 0.75 }];
    expect(remainingMs(samples, NOW)).toBeCloseTo(120_000);
  });
  it("is said no more exactly than it is known", () => {
    expect(leftText(20_000)).toBe("under a minute left");
    expect(leftText(61_000)).toBe("about 2 minutes left");
    expect(leftText(60_000)).toBe("about 1 minute left");
    expect(leftText(4_000_000)).toBe("over an hour left");
  });
});

describe("the words on the progress panel", () => {
  it("say how long ago the last step was", () => {
    expect([2_000, 6_400, 89_000, 130_000, 60_000 * 9].map(agoText)).toEqual(["just now", "6 seconds ago", "89 seconds ago", "2 minutes ago", "9 minutes ago"]);
  });
  it("list the steps the class is at, in the order a paper goes through them", () => {
    expect(stepsText({ waiting: 1, reading: 3, marking: 6, settling: 1, feedback: 2 })).toBe("3 being read · 6 being marked · 1 having disagreements settled · 2 getting feedback written · 1 waiting its turn");
    expect(stepsText({ waiting: 2, reading: 0, marking: 0, settling: 0, feedback: 0 })).toBe("2 waiting their turn");
    expect(stepsText({ waiting: 0, reading: 0, marking: 0, settling: 0, feedback: 0 })).toBe("");
  });
});

describe("the line beside an assessment in the list", () => {
  it("says it is being marked and how far it has got", () => {
    expect(listStatus([script("a", "marked"), script("b", "reading"), script("c", "error")])).toEqual({ tone: "working", text: "Being marked: 1 of 3 done" });
  });
  it("says when papers have stopped and nothing is running", () => {
    expect(listStatus([script("a", "marked"), script("b", "error")])).toEqual({ tone: "problem", text: "1 of 2 stopped with a problem" });
  });
  it("says when it is all marked, and how much there is to check", () => {
    expect(listStatus([{ id: "a", status: "marked", needs_review_count: 3 }, { id: "b", status: "reviewed", needs_review_count: 0 }])).toEqual({ tone: "done", text: "2 marked · 3 to check" });
    expect(listStatus([script("a", "marked")])).toEqual({ tone: "done", text: "1 marked" });
  });
  it("says nothing before any papers are in", () => expect(listStatus([])).toBeNull());
});
