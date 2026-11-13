import { describe, expect, it } from "vitest";
import { drainPurge, pathsInUse } from "./retention.server";

type Tables = Record<string, Record<string, unknown>[]>;

/** Just enough of the database client for the purge: the queue, the tables that name files, and file removal. */
function fakeAdmin(tables: Tables, failing?: string) {
  const removed: Record<string, string[]> = {};
  const admin = {
    removed, tables,
    from: (table: string) => ({
      select: (column: string) => {
        const rows = () => tables[table] ?? [];
        const answer = (keep: (row: Record<string, unknown>) => boolean) => Promise.resolve(table === failing ? { data: null, error: { message: "down" } } : { data: rows().filter(keep), error: null });
        return {
          in: (_: string, paths: string[]) => answer((row) => paths.includes(row[column] as string)),
          overlaps: (_: string, paths: string[]) => answer((row) => (row[column] as string[]).some((path) => paths.includes(path))),
          order: () => ({ limit: () => Promise.resolve({ data: rows(), error: null }) }),
        };
      },
      delete: () => ({ in: (_: string, ids: number[]) => { tables[table] = (tables[table] ?? []).filter((row) => !ids.includes(row["id"] as number)); return Promise.resolve({ error: null }); } }),
    }),
    storage: { from: (bucket: string) => ({ remove: (paths: string[]) => { removed[bucket] = [...(removed[bucket] ?? []), ...paths]; return Promise.resolve({ error: null }); } }) },
  };
  return admin as typeof admin & Parameters<typeof drainPurge>[0];
}

const queue = (rows: [string, string][]) => rows.map(([bucket, path], id) => ({ id, bucket, path }));

describe("removing queued files", () => {
  it("keeps a file that a page, a script page, an upload or a crop still names", async () => {
    const admin = fakeAdmin({
      storage_purge: queue([["scans", "u/pages/1.jpg"], ["scans", "u/thumbs/1.jpg"], ["scans", "u/scan.pdf"], ["scans", "u/pages/old.jpg"], ["crops", "u/s/q_0.jpg"], ["crops", "u/s/gone.jpg"]]),
      batch_pages: [{ image_path: "u/pages/1.jpg", thumb_path: null }],
      script_pages: [{ image_path: "u/pages/1.jpg", thumb_path: "u/thumbs/1.jpg" }],
      batches: [{ file_paths: ["u/scan.pdf"] }],
      answer_crops: [{ image_path: "u/s/q_0.jpg" }],
    });
    expect(await drainPurge(admin)).toBe(6);
    expect(admin.removed).toEqual({ scans: ["u/pages/old.jpg"], crops: ["u/s/gone.jpg"] });
    expect(admin.tables["storage_purge"]).toEqual([]);
  });
  it("removes nothing, and leaves the queue, when it cannot tell what is in use", async () => {
    const admin = fakeAdmin({ storage_purge: queue([["scans", "u/pages/1.jpg"]]) }, "script_pages");
    await expect(drainPurge(admin)).rejects.toThrow("still in use");
    expect(admin.removed).toEqual({});
    expect(admin.tables["storage_purge"]).toHaveLength(1);
  });
  it("asks about many paths a few at a time", async () => {
    const paths = Array.from({ length: 95 }, (_, i) => `u/pages/${i}.jpg`);
    const admin = fakeAdmin({ batch_pages: [{ image_path: "u/pages/94.jpg", thumb_path: null }] });
    expect([...(await pathsInUse(admin, "scans", paths))]).toEqual(["u/pages/94.jpg"]);
  });
});
