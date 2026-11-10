/** Putting a student's uploaded pages into question order. Pure; no I/O. */

/** Pages sent in one request. Beyond this a script is left in upload order rather than sent in pieces. */
export const MAX_PAGES_TO_ORDER = 20;

export const ORDER_PROMPT = (count: number, questionNumbers: string[]) => `These are photos of the ${count} pages of one student's exam paper. They are labelled PAGE 1 to PAGE ${count} in the order they were uploaded, which may be wrong.
Work out the order the pages come in the paper. Use the printed question numbers and part letters, any printed page numbers, and the way questions run on: a page that carries on a question from the page before prints no new question number at its top.
You are not marking or transcribing. Ignore the handwriting except to tell which question a page belongs to.
Question numbers on this paper, in order: ${questionNumbers.join(", ")}.
Return only JSON: {"order":[2,1,3]} listing the uploaded page labels in the correct reading order, each exactly once.`;

/**
 * The suggested order as zero-based positions into the uploaded list, or null unless it is
 * exactly a rearrangement of every page. A partial or repeated list is never applied:
 * losing or duplicating a page is worse than leaving the upload order alone.
 */
export function validOrder(order: unknown, count: number): number[] | null {
  if (!Array.isArray(order) || order.length !== count) return null;
  const seen = new Set<number>();
  for (const label of order) {
    if (typeof label !== "number" || !Number.isInteger(label) || label < 1 || label > count || seen.has(label)) return null;
    seen.add(label);
  }
  return order.map((label: number) => label - 1);
}
