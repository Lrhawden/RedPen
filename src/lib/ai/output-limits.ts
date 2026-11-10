/**
 * How much room each kind of request gets for its answer. Thinking room is added on top
 * of these by call-model, so they describe the visible reply only.
 */
export const DEFAULT_OUTPUT_TOKENS = 4000;
export const READING_MIN_OUTPUT_TOKENS = 2000;
export const MARKING_MIN_OUTPUT_TOKENS = 4000;
export const MARKING_MAX_OUTPUT_TOKENS = 16000;

export function readingOutputTokens(questionCount: number): number {
  const calculated = 2 * (150 + Math.max(0, questionCount) * 100);
  return Math.min(DEFAULT_OUTPUT_TOKENS, Math.max(READING_MIN_OUTPUT_TOKENS, calculated));
}

export function markingOutputTokens(calculated: number): number {
  return Math.min(MARKING_MAX_OUTPUT_TOKENS, Math.max(MARKING_MIN_OUTPUT_TOKENS, calculated));
}

/** The room given to the single retry after a reply was cut off. */
export function doubledOutputTokens(maxTokens: number | undefined): number {
  return 2 * (maxTokens ?? DEFAULT_OUTPUT_TOKENS);
}
