export interface ReadingJobProgress {
  script_id: string | null;
  status: string;
  updated_at: string;
  locked_at: string | null;
}

/** Page counts and three-minute activity rule for a script's reading jobs. */
export function readingProgress(jobs: ReadingJobProgress[], scriptId: string, nowMs: number) {
  const own = jobs.filter((j) => j.script_id === scriptId);
  const done = own.filter((j) => j.status === "done").length;
  const latest = own.reduce((latest, j) => Math.max(latest, Date.parse(j.updated_at), j.locked_at ? Date.parse(j.locked_at) : 0), 0);
  return {
    done,
    total: own.length,
    page: own.length ? Math.min(done + 1, own.length) : 0,
    stalled: !own.length || nowMs - latest >= 180_000,
  };
}
