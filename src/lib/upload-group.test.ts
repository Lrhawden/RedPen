import { describe, expect, it } from "vitest";
import { appendedPaths, combinePages, ignoresQr, openUpload, orderPages, UPLOAD_IGNORING_QR } from "./upload-group";

const b = (id: string, status: string, created_at: string, source = "upload") => ({ id, status, created_at, source });
const p = (id: string, batch_id: string, page_index: number, template_page_number: number | null) => ({ id, batch_id, page_index, template_page_number });

describe("openUpload", () => {
  it("is the newest upload not yet confirmed", () => {
    expect(openUpload([b("a", "awaiting_confirmation", "2026-11-17T09:00"), b("b", "received", "2026-11-17T10:00"), b("c", "confirmed", "2026-11-17T11:00")])?.id).toBe("b");
  });
  it("is none when every upload is confirmed, emailed or being sorted", () => {
    expect(openUpload([b("a", "confirmed", "2026-11-17T09:00"), b("e", "received", "2026-11-17T10:00", "email")])).toBeNull();
    expect(openUpload([b("a", "processing", "2026-11-17T09:00")])).toBeNull();
    expect(openUpload([b("a", "received", "2026-11-17T09:00")], (x) => x.id === "a")).toBeNull();
  });
  it("leaves alone an upload that stopped with a problem", () => {
    expect(openUpload([b("a", "error", "2026-11-17T09:00")])).toBeNull();
  });
  it("can be an upload whose QR codes are ignored, and says so", () => {
    const open = openUpload([b("a", "received", "2026-11-17T09:00", UPLOAD_IGNORING_QR)]);
    expect(open?.id).toBe("a");
    expect(ignoresQr(open!)).toBe(true);
    expect(ignoresQr(b("x", "received", "2026-11-17T09:00"))).toBe(false);
  });
});

describe("appendedPaths", () => {
  it("numbers new files on from the ones already there", () => {
    expect(appendedPaths("t/a/b", 3, ["Scan 2.pdf", "x.pdf"])).toEqual(["t/a/b/originals/003-Scan_2.pdf", "t/a/b/originals/004-x.pdf"]);
  });
});

describe("combinePages", () => {
  it("keeps the earlier pages and adds this upload's", () => {
    const out = combinePages([p("e1", "A", 7, 1), p("e2", "A", 8, 2)], [p("c3", "B", 0, 3), p("c4", "B", 1, 4)]);
    expect(out.map((x) => x.id)).toEqual(["e1", "e2", "c3", "c4"]);
  });
  it("replaces an earlier page that this upload has again", () => {
    const out = combinePages([p("e1", "A", 0, 1), p("e2", "A", 1, 2)], [p("c2", "B", 0, 2)]);
    expect(out.map((x) => x.id)).toEqual(["e1", "c2"]);
  });
  it("keeps unnumbered pages in order, the earlier upload first", () => {
    const out = combinePages([p("e1", "A", 9, null), p("e2", "A", 10, null)], [p("c1", "B", 0, null)]);
    expect(out.map((x) => x.id)).toEqual(["e1", "e2", "c1"]);
  });
});

describe("orderPages", () => {
  it("orders by page number, then by scan order within an upload", () => {
    expect(orderPages([p("x", "A", 5, 2), p("y", "A", 1, null), p("z", "A", 0, null), p("w", "A", 3, 1)]).map((x) => x.id)).toEqual(["w", "x", "z", "y"]);
  });
});
