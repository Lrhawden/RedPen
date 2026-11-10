export class JobCancelledError extends Error {
  constructor() { super("Expansion stopped"); }
}

/** Poll only while this job is running; cancellation is persisted across requests. */
export async function watchCancellation(readStatus: () => Promise<string | null>, intervalMs = 1000) {
  const controller = new AbortController();
  let stopped = false;
  let timer: ReturnType<typeof setTimeout> | undefined;
  const check = async () => {
    try {
      if (await readStatus() !== "running") controller.abort(new JobCancelledError());
    } catch (error) {
      controller.abort(error);
    }
    if (!stopped && !controller.signal.aborted) timer = setTimeout(() => { void check(); }, intervalMs);
  };
  await check();
  return { signal: controller.signal, dispose: () => { stopped = true; clearTimeout(timer); } };
}