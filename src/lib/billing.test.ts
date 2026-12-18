import { createHmac } from "node:crypto";
import { describe, expect, it } from "vitest";
import { billFor, capReached, formatPence, onFreeList, pagesBought, pagesPrice, upToEstimate } from "./billing";
import { verifyStripeSignature } from "./billing.server";

const none = { balancePages: 0, freeRemarksLeft: 3, setupDue: false };

describe("pay per batch", () => {
  it("charges 2p a page with a £2 minimum", () => {
    expect(pagesPrice(0)).toEqual({ pence: 0, minimumApplied: false });
    expect(pagesPrice(30)).toEqual({ pence: 200, minimumApplied: true });
    expect(pagesPrice(600)).toEqual({ pence: 1200, minimumApplied: false });
  });

  it("bills a class set's new pages, with the set-up fee only when the paper is new", () => {
    const papers = Array.from({ length: 30 }, () => ({ pages: 20, remark: false }));
    const bill = billFor(papers, { ...none, setupDue: true });
    expect(bill).toMatchObject({ newPages: 600, pagesDue: 600, setupFeePence: 300, amountPence: 1500 });
    expect(billFor(papers, none).amountPence).toBe(1200);
  });

  it("gives the first re-marks free, then charges re-marks by the page", () => {
    const remarks = Array.from({ length: 5 }, () => ({ pages: 10, remark: true }));
    const bill = billFor(remarks, none);
    expect(bill).toMatchObject({ freeRemarks: 3, remarkPages: 20, pagesDue: 20, amountPence: 200, minimumApplied: true });
    expect(billFor(remarks.slice(0, 3), none).amountPence).toBe(0);
  });

  it("uses pages already paid for before asking for more, and never charges set-up with nothing to pay", () => {
    const bill = billFor([{ pages: 20, remark: true }], { balancePages: 80, freeRemarksLeft: 0, setupDue: true });
    expect(bill).toMatchObject({ pagesCovered: 20, pagesDue: 0, amountPence: 0, setupFeePence: 0 });
    const part = billFor([{ pages: 120, remark: false }], { balancePages: 80, freeRemarksLeft: 0, setupDue: false });
    expect(part).toMatchObject({ pagesCovered: 80, pagesDue: 40, amountPence: 200 });
  });

  it("counts a minimum payment as the pages it covers", () => {
    expect(pagesBought(200, 0)).toBe(100);
    expect(pagesBought(500, 300)).toBe(100);
    expect(pagesBought(1200, 0)).toBe(600);
  });

  it("shows an up-to price for a whole class", () => {
    expect(upToEstimate(30, 20, true)).toBe(1500);
    expect(upToEstimate(0, 20, true)).toBe(0);
  });

  it("caps an assessment's AI spend at what was paid, and never caps one with nothing paid", () => {
    expect(capReached(100, 0)).toBe(false);
    expect(capReached(1, 200)).toBe(false);
    expect(capReached(2.6, 200)).toBe(true);
  });

  it("formats prices", () => {
    expect(formatPence(40)).toBe("40p");
    expect(formatPence(1500)).toBe("£15");
    expect(formatPence(1240)).toBe("£12.40");
  });

  it("matches the free list by whole address or by domain", () => {
    expect(onFreeList("Lee@School.org.uk", "@school.org.uk")).toBe(true);
    expect(onFreeList("a@b.com", "x@y.com, a@b.com")).toBe(true);
    expect(onFreeList("a@b.com", "@school.org.uk")).toBe(false);
    expect(onFreeList("a@b.com", "")).toBe(false);
    expect(onFreeList(null, "a@b.com")).toBe(false);
  });
});

describe("Stripe webhook signature", () => {
  const secret = "whsec_test";
  const payload = JSON.stringify({ type: "checkout.session.completed" });
  const sign = (t: number, body = payload) => `t=${t},v1=${createHmac("sha256", secret).update(`${t}.${body}`).digest("hex")}`;

  it("accepts Stripe's own signature", () => {
    expect(verifyStripeSignature(payload, sign(1000), secret, 1000)).toBe(true);
  });
  it("refuses a changed body, a wrong secret, an old request or no header", () => {
    expect(verifyStripeSignature(payload + " ", sign(1000), secret, 1000)).toBe(false);
    expect(verifyStripeSignature(payload, sign(1000), "whsec_other", 1000)).toBe(false);
    expect(verifyStripeSignature(payload, sign(1000), secret, 1000 + 301)).toBe(false);
    expect(verifyStripeSignature(payload, null, secret, 1000)).toBe(false);
  });
});
