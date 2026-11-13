/**
 * Question numbers as they are compared. Pure; no I/O.
 *
 * A model asked about "Question Q13(a)" often answers "13(a)", and one asked about "3 (b)(ii)" may
 * answer "3bii". Spaces, brackets, case and a leading "Q" or "Question" carry no information, so they
 * are dropped before two numbers are compared. Without this a reader's answer came back under a
 * number nothing matched and was thrown away.
 */
export const questionKey = (number: string): string => number.replace(/[\s()]/g, "").toLowerCase().replace(/^(?:question|q)\.?(?=\d)/, "");
