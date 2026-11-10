import type Anthropic from "@anthropic-ai/sdk";

/** A correction carries no images and does not resend the original prompt. */
export function correctionMessages(previousReply: string, issues: string): Anthropic.Beta.BetaMessageParam[] {
  return [{
    role: "user",
    content: [{ type: "text", text: `Correct this previous reply into the required JSON.\n\nPrevious reply:\n${previousReply}\n\nValidation errors:\n${issues}\n\nReturn corrected JSON only.` }],
  }];
}

/** Completed role checkpoints are reused; only the other roles are called again. */
export function missingPasses<T extends string>(required: readonly T[], completed: readonly string[]): T[] {
  const done = new Set(completed);
  return required.filter((r) => !done.has(r));
}

export const maxWords = (text: string, limit: number) => text.trim().split(/\s+/).filter(Boolean).slice(0, limit).join(" ");
/** Keeps the first sentences of a text. A sentence ends at . ! or ? followed by a space, so "4.5" and "0.67" stay whole. */
export const maxSentences = (text: string, limit: number) => text.trim().split(/(?<=[.!?])\s+/).filter(Boolean).slice(0, limit).join(" ");
