import { describe, expect, it } from "vitest";
import { fetchAllPages, fetchInChunks, PILOT_JOB_CHUNK_SIZE } from "./query-pagination";

describe("analysis query batching", () => {
  it("pages in 1000-row ranges until exhausted", async () => {
    const ranges: [number, number][] = [];
    const rows = await fetchAllPages<number>(async (from, to) => {
      ranges.push([from, to]);
      const size = from === 0 ? 1000 : 1;
      return Array.from({ length: size }, (_, i) => from + i);
    });
    expect(ranges).toEqual([[0, 999], [1000, 1999]]);
    expect(rows).toHaveLength(1001);
  });
  it("makes one final request for an exact multiple of 1000", async () => {
    const sizes: number[] = [];
    await fetchAllPages(async (from) => {
      const size = from === 0 ? 1000 : 0;
      sizes.push(size);
      return new Array(size).fill(1);
    });
    expect(sizes).toEqual([1000, 0]);
  });
  it("fetches pilot calls in chunks of 50 job ids", async () => {
    const sizes: number[] = [];
    const ids = Array.from({ length: 101 }, (_, i) => `job-${i}`);
    const fetched = await fetchInChunks(ids, PILOT_JOB_CHUNK_SIZE, async (chunk) => {
      sizes.push(chunk.length);
      return chunk;
    });
    expect(sizes).toEqual([50, 50, 1]);
    expect(fetched).toEqual(ids);
  });
});
