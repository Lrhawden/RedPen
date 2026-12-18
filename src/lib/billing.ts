/**
 * Pay per batch (owner's pricing, December 2026). Pure rules, shared by the browser and the server.
 * A teacher pays for the pages of a class's papers before they are marked: PAGE_PENCE a page, at least
 * MIN_PENCE a payment, plus SETUP_PENCE the first time a paper is paid for. Each assessment has FREE_REMARKS
 * re-marks free, then a re-mark is paid by the page like a first marking. What is paid for an assessment and
 * not yet used (a payment topped up to the minimum) covers its later pages and re-marks. There are no credits
 * or packs to buy in advance (owner's decision).
 */
export const PAGE_PENCE = 2;
export const MIN_PENCE = 200;
export const SETUP_PENCE = 300;
export const FREE_REMARKS = 3;
/** Thrown by the server when pages need paying for first; the browser recognises it by this text. */
export const PAYMENT_NEEDED = "Payment needed before these papers can be marked.";
/** AI cost is counted in US dollars (ai_calls.cost_usd). Used only for the spend cap. */
export const USD_PER_GBP = 1.3;

export interface PaperToMark {
  /** Pages of the student's paper that will be read. */
  pages: number;
  /** The student's paper was paid for before, so reading it again is a re-mark. */
  remark: boolean;
}

export interface Account {
  /** Pages paid for this assessment and not yet used. */
  balancePages: number;
  /** Re-marks of this assessment still free. */
  freeRemarksLeft: number;
  /** Nothing has been paid for this paper yet, so its one-off set-up fee is due with the first payment. */
  setupDue: boolean;
}

export interface Bill {
  /** Pages being marked for the first time. */
  newPages: number;
  /** Papers re-marked free of charge. */
  freeRemarks: number;
  /** Pages of re-marks beyond the free ones. */
  remarkPages: number;
  /** Pages to be paid for now: newPages and remarkPages less what was already paid. */
  pagesDue: number;
  /** Pages covered by an earlier payment for this assessment. */
  pagesCovered: number;
  setupFeePence: number;
  /** What the teacher pays now, in pence. 0 means marking can start straight away. */
  amountPence: number;
  /** True when the minimum charge raised the amount above the pages' price. */
  minimumApplied: boolean;
}

/** The price of pages paid for in one payment, before any set-up fee. */
export function pagesPrice(pages: number): { pence: number; minimumApplied: boolean } {
  if (pages <= 0) return { pence: 0, minimumApplied: false };
  const pence = pages * PAGE_PENCE;
  return pence < MIN_PENCE ? { pence: MIN_PENCE, minimumApplied: true } : { pence, minimumApplied: false };
}

/** What confirming these papers costs, given what the assessment already has. */
export function billFor(papers: PaperToMark[], account: Account): Bill {
  let newPages = 0, remarkPages = 0, freeRemarks = 0;
  let free = Math.max(0, account.freeRemarksLeft);
  for (const p of papers) {
    const pages = Math.max(0, Math.round(p.pages));
    if (!p.remark) newPages += pages;
    else if (free > 0) { free--; freeRemarks++; }
    else remarkPages += pages;
  }
  const chargeable = newPages + remarkPages;
  const pagesCovered = Math.min(chargeable, Math.max(0, account.balancePages));
  const pagesDue = chargeable - pagesCovered;
  const price = pagesPrice(pagesDue);
  const setupFeePence = pagesDue > 0 && account.setupDue ? SETUP_PENCE : 0;
  return { newPages, freeRemarks, remarkPages, pagesDue, pagesCovered, setupFeePence, amountPence: price.pence + setupFeePence, minimumApplied: price.minimumApplied };
}

/** How many pages a payment of this many pence (less any set-up fee) buys: a minimum charge buys the pages it covers. */
export function pagesBought(amountPence: number, setupFeePence: number): number {
  return Math.floor(Math.max(0, amountPence - setupFeePence) / PAGE_PENCE);
}

/** The most a class set can cost, shown when an assessment is set up: every student, every page of the paper. */
export function upToEstimate(students: number, paperPages: number, setupDue: boolean): number {
  const price = pagesPrice(Math.max(0, students) * Math.max(0, paperPages));
  return price.pence + (price.pence > 0 && setupDue ? SETUP_PENCE : 0);
}

/** Has an assessment spent on AI all that was paid for it? Assessments with nothing paid (free accounts) have no cap. */
export function capReached(spentUsd: number, paidPence: number): boolean {
  if (paidPence <= 0) return false;
  return spentUsd >= (paidPence / 100) * USD_PER_GBP;
}

/** "£2.40", "£3", "40p". */
export function formatPence(pence: number): string {
  const p = Math.round(pence);
  if (p < 100) return `${p}p`;
  return p % 100 === 0 ? `£${p / 100}` : `£${(p / 100).toFixed(2)}`;
}

/** Is this email on the free list (BILLING_FREE_EMAILS)? Entries are whole addresses or "@school.org.uk" for a whole domain. */
export function onFreeList(email: string | null | undefined, list: string | null | undefined): boolean {
  if (!email || !list) return false;
  const e = email.trim().toLowerCase();
  return list.split(/[,;\s]+/).map((x) => x.trim().toLowerCase()).filter(Boolean)
    .some((entry) => (entry.startsWith("@") ? e.endsWith(entry) : e === entry));
}
