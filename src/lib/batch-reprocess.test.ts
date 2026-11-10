import { describe, expect, it } from "vitest";
import { REPROCESS_BODY, canReprocess, resumeMustReprocess, stalePagePaths } from "./batch-reprocess";
import { UNREADABLE_SCAN_MESSAGE } from "./pdf-options";

describe("re-processing an upload", () => {
  it("is offered while the upload is waiting for its split check or has failed", () => {
    expect(canReprocess({ status: "awaiting_confirmation", file_paths: ["a.pdf"] })).toBe(true);
    expect(canReprocess({ status: "error", file_paths: ["a.pdf"] })).toBe(true);
  });
  it("is not offered once the upload is confirmed, because its scripts use the same page images", () => {
    expect(canReprocess({ status: "confirmed", file_paths: ["a.pdf"] })).toBe(false);
  });
  it("is not offered before the first sort, while sorting, or for a rejected email", () => {
    for (const status of ["received", "processing", "rejected", null]) expect(canReprocess({ status, file_paths: ["a.pdf"] })).toBe(false);
  });
  it("is not offered when the original files are gone", () => {
    expect(canReprocess({ status: "awaiting_confirmation", file_paths: [] })).toBe(false);
  });
  it("tells the teacher what is lost and what is kept", () => {
    expect(REPROCESS_BODY).toMatch(/lost/);
    expect(REPROCESS_BODY).toMatch(/already confirmed and marked are not affected/);
  });
});

describe("old page images after re-processing", () => {
  const old = [
    { image_path: "t/a/b/pages/0.jpg", thumb_path: "t/a/b/thumbs/0.jpg" },
    { image_path: "t/a/b/pages/0-right.jpg", thumb_path: null },
    { image_path: "t/a/b/pages/1.jpg", thumb_path: "t/a/b/thumbs/1.jpg" },
  ];
  it("keeps every image the new run wrote, even one an old later page pointed at", () => {
    expect(stalePagePaths(old, ["t/a/b/pages/0.jpg", "t/a/b/thumbs/0.jpg", "t/a/b/pages/1.jpg", "t/a/b/thumbs/1.jpg"])).toEqual(["t/a/b/pages/0-right.jpg"]);
  });
  it("removes images of pages that no longer exist, and a thumbnail that was not made again", () => {
    expect(stalePagePaths(old, ["t/a/b/pages/0.jpg"]).sort()).toEqual(["t/a/b/pages/0-right.jpg", "t/a/b/pages/1.jpg", "t/a/b/thumbs/0.jpg", "t/a/b/thumbs/1.jpg"]);
  });
  it("has nothing to remove for an upload with no earlier pages", () => expect(stalePagePaths([], ["x"])).toEqual([]));
});

describe("continuing a failed upload", () => {
  it("does every page again when the earlier attempt could not read the images", () => {
    expect(resumeMustReprocess({ status: "error", error: UNREADABLE_SCAN_MESSAGE })).toBe(true);
  });
  it("otherwise carries on from where it stopped", () => {
    expect(resumeMustReprocess({ status: "error", error: "Couldn't save a page." })).toBe(false);
    expect(resumeMustReprocess({ status: "received", error: null })).toBe(false);
  });
});
