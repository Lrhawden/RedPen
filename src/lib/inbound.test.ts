import { describe, expect, it } from "vitest";
import { canAppend, inboxCodes, pickAttachments, safeEqual, senderAllowed, senderEmail } from "./inbound";

const pdf = (n: string, bytes = 30) => ({ Name: n, ContentType: "application/pdf", Content: "A".repeat(Math.ceil(bytes / 3) * 4) });

describe("inbound scans", () => {
  it("wrong token is rejected, right token accepted", () => {
    expect(safeEqual("abc123", "abc124")).toBe(false);
    expect(safeEqual("abc123", "abc12")).toBe(false);
    expect(safeEqual("abc123", "abc123")).toBe(true);
  });
  it("finds the inbox code in To, Cc or OriginalRecipient", () => {
    const m = { To: "Copier <x@other.org>", CcFull: [{ Email: "K7Q2@scans.school.uk" }], OriginalRecipient: "zz9@scans.school.uk" };
    expect(inboxCodes(m, "scans.school.uk")).toEqual(["k7q2", "zz9"]);
    expect(inboxCodes({ To: "a@b.com" }, "scans.school.uk")).toEqual([]);
  });
  it("only the teacher's own email or an allowed domain may send", () => {
    expect(senderAllowed("me@gmail.com", "Me@gmail.com", [])).toBe(true);
    expect(senderAllowed("copier@school.org.uk", "me@gmail.com", ["school.org.uk"])).toBe(true);
    expect(senderAllowed("evil@notschool.org.uk", "me@gmail.com", ["school.org.uk"])).toBe(false);
    expect(senderEmail({ From: "Copier <Copier@School.org.uk>" })).toBe("copier@school.org.uk");
  });
  it("keeps PDF/JPG/PNG only and rejects over 40 MB", () => {
    const r = pickAttachments([pdf("a.pdf"), { Name: "x.docx", Content: "AAAA" }, { Name: "p.JPG", Content: "AAAA" }]);
    expect("files" in r && r.files.map((f) => f.contentType)).toEqual(["application/pdf", "image/jpeg"]);
    expect(pickAttachments([pdf("big.pdf", 41 * 1024 * 1024)])).toHaveProperty("error");
    expect(pickAttachments([])).toHaveProperty("error");
  });
  it("three emails within 10 minutes append to one batch", () => {
    const t0 = Date.parse("2026-11-06T10:00:00Z");
    const b = { status: "received", sender_email: "copier@school.org.uk", created_at: new Date(t0).toISOString(), source: "email" };
    expect(canAppend(b, "copier@school.org.uk", t0 + 2 * 60_000)).toBe(true);
    expect(canAppend(b, "copier@school.org.uk", t0 + 9 * 60_000)).toBe(true);
    expect(canAppend(b, "copier@school.org.uk", t0 + 11 * 60_000)).toBe(false);
    expect(canAppend(b, "other@school.org.uk", t0 + 60_000)).toBe(false);
    expect(canAppend({ ...b, status: "processing" }, "copier@school.org.uk", t0 + 60_000)).toBe(false);
  });
});
