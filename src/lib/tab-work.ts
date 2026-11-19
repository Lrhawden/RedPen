/**
 * Work that runs in this browser tab and stops if the tab is closed or refreshed: uploading files,
 * sorting pages, confirming the split, building PDFs. Its state is kept here, outside any component,
 * and not in the component that started it.
 *
 * A component's own "busy" flag is lost when the component is taken off the screen, while the work
 * it started carries on: switching from the Scans tab to the Mark tab took the leave warning away in
 * the middle of a confirmation, and brought back a live Confirm button (a class was once confirmed
 * twice at once that way). Kept here, the work is shown wherever the teacher goes in the app, the
 * warning before closing the tab lasts exactly as long as the work does, and a screen that comes back
 * finds its work still running. No I/O of its own.
 */
export interface TabTask {
  /** What the work is on, so the same work is not shown twice and a screen can find its own: "sort:<upload id>". */
  id: string;
  /** What is being done, as a teacher would say it: "Sorting pages". */
  label: string;
  /** Where it has got to: "Page 14 of 80". */
  detail: string;
  done: number | null;
  total: number | null;
  startedAt: number;
}

export interface TabWork {
  /** Say where the work has got to. Ignored once the work has ended. */
  report: (detail: string, done?: number | null, total?: number | null) => void;
  end: () => void;
}

let tasks: readonly TabTask[] = [];
const owners = new Map<string, symbol>();
const listeners = new Set<() => void>();
const emit = () => { for (const listener of [...listeners]) listener(); };

export function subscribeTabWork(listener: () => void): () => void {
  listeners.add(listener);
  return () => { listeners.delete(listener); };
}

/** The work running now, oldest first. The same array until something changes, so it can be used as a store snapshot. */
export const tabTasks = (): readonly TabTask[] => tasks;
export const tabTask = (id: string): TabTask | null => tasks.find((t) => t.id === id) ?? null;

/**
 * Start a piece of work. Starting one with an id that is already running takes its place, and the
 * earlier one can then neither report nor end it.
 */
export function startTabWork(id: string, label: string, detail = ""): TabWork {
  const owner = Symbol(id);
  owners.set(id, owner);
  tasks = [...tasks.filter((t) => t.id !== id), { id, label, detail, done: null, total: null, startedAt: Date.now() }];
  emit();
  const mine = () => owners.get(id) === owner;
  return {
    report(detail, done = null, total = null) {
      if (!mine()) return;
      tasks = tasks.map((t) => (t.id === id ? { ...t, detail, done, total } : t));
      emit();
    },
    end() {
      if (!mine()) return;
      owners.delete(id);
      tasks = tasks.filter((t) => t.id !== id);
      emit();
    },
  };
}

/** Runs `work` as a piece of tab work, ended whether it finishes or fails. */
export async function withTabWork<T>(id: string, label: string, work: (task: TabWork) => Promise<T>, detail = ""): Promise<T> {
  const task = startTabWork(id, label, detail);
  try { return await work(task); } finally { task.end(); }
}

/** The line a teacher reads: "Sorting pages: page 14 of 80". */
export const taskLine = (t: Pick<TabTask, "label" | "detail">): string => (t.detail ? `${t.label}: ${t.detail.replace(/^./, (c) => c.toLowerCase())}` : t.label);

/** What the browser's own leave warning is about, for the places that can show words (signing out). */
export function leaveWarning(running: readonly Pick<TabTask, "label">[]): string {
  const what = [...new Set(running.map((t) => t.label.toLowerCase()))];
  const list = what.length > 1 ? `${what.slice(0, -1).join(", ")} and ${what.at(-1)}` : what[0] ?? "work";
  return `Still running in this tab: ${list}. It stops if you close this tab, refresh it or sign out, and has to be started again.`;
}

/** For tests. */
export function resetTabWork() { tasks = []; owners.clear(); emit(); }
