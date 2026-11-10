/** The API returns at most this many rows per request, whatever limit is asked for. */
export const QUERY_PAGE_SIZE = 1000;
/** Job ids per request when loading AI calls, small enough that one chunk's calls stay under a page. */
export const PILOT_JOB_CHUNK_SIZE = 50;

/** Fetches every row, including exact multiples of the API's 1000-row page size. The query must have a stable order. */
export async function fetchAllPages<T>(fetchPage: (from: number, to: number) => Promise<T[]>): Promise<T[]> {
  const all: T[] = [];
  for (let from = 0; ; from += QUERY_PAGE_SIZE) {
    const rows = await fetchPage(from, from + QUERY_PAGE_SIZE - 1);
    all.push(...rows);
    if (rows.length < QUERY_PAGE_SIZE) return all;
  }
}

export async function fetchInChunks<T, R>(items: T[], chunkSize: number, fetchChunk: (chunk: T[]) => Promise<R[]>): Promise<R[]> {
  if (chunkSize < 1) throw new Error("Chunk size must be positive");
  const out: R[] = [];
  for (let from = 0; from < items.length; from += chunkSize) {
    out.push(...await fetchChunk(items.slice(from, from + chunkSize)));
  }
  return out;
}
