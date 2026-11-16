/** Merge expanded-scheme passes with existing teacher guidance. Pure. */
export interface GuidanceParts {
  concept: string;
  accept: string[];
  reject: string[];
  keywords: string[];
}

export function unionCI(...lists: string[][]): string[] {
  const seen = new Set<string>();
  const out: string[] = [];
  for (const list of lists)
    for (const raw of list) {
      const v = raw.trim();
      const k = v.toLowerCase().replace(/\s+/g, " ");
      if (!v || seen.has(k)) continue;
      seen.add(k);
      out.push(v);
    }
  return out;
}

/**
 * Existing entries always survive (teacher edits are never deleted) and come first.
 * Concept: keep the existing one if set, otherwise the longer of the passes.
 */
export function mergeGuidance(existing: GuidanceParts | null, passes: GuidanceParts[]): GuidanceParts {
  const longest = passes.map((p) => p.concept.trim()).sort((a, b) => b.length - a.length)[0] ?? "";
  const ex = existing ?? { concept: "", accept: [], reject: [], keywords: [] };
  return {
    concept: ex.concept.trim() ? ex.concept : longest,
    accept: unionCI(ex.accept, ...passes.map((p) => p.accept)),
    reject: unionCI(ex.reject, ...passes.map((p) => p.reject)),
    keywords: unionCI(ex.keywords, ...passes.map((p) => p.keywords)),
  };
}

/**
 * When a paper is set up again its questions are replaced, and their guidance with them. This pairs
 * each new question with the old one of the same number (compared with questionKey) and returns the
 * guidance to keep: the wordings accepted and refused, the key words and the idea rewarded. Questions
 * whose old guidance was empty get none. Pure.
 */
export function carriedGuidance(
  before: { key: string; guidance: GuidanceParts | null }[],
  after: { id: string; key: string }[],
): (GuidanceParts & { question_id: string })[] {
  const old = new Map(before.filter((b) => b.guidance).map((b) => [b.key, b.guidance!]));
  return after.flatMap((q) => {
    const g = old.get(q.key);
    if (!g || (!g.concept.trim() && !g.accept.length && !g.reject.length && !g.keywords.length)) return [];
    return [{ question_id: q.id, concept: g.concept, accept: g.accept, reject: g.reject, keywords: g.keywords }];
  });
}
