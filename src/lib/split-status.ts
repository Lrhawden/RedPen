export const NO_READING_JOBS_MESSAGE = "No numbered pages found. Check the page numbers and confirm again.";

export function partitionScriptsByReadingJobs(scriptIds: string[], jobs: { scriptId: string }[]) {
  const withJobs = new Set(jobs.map((job) => job.scriptId));
  return {
    reading: scriptIds.filter((id) => withJobs.has(id)),
    error: scriptIds.filter((id) => !withJobs.has(id)),
  };
}
