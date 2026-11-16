import { describe, expect, it } from "vitest";
import { carriedGuidance } from "./scheme-merge";

describe("carriedGuidance", () => {
  const g = (accept: string[]) => ({ concept: "", accept, reject: [], keywords: [] });
  it("keeps the teacher's wordings on the question with the same number", () => {
    const out = carriedGuidance([{ key: "2a", guidance: g(["retina"]) }, { key: "3a", guidance: null }], [{ id: "new2a", key: "2a" }, { id: "new3a", key: "3a" }]);
    expect(out).toEqual([{ question_id: "new2a", concept: "", accept: ["retina"], reject: [], keywords: [] }]);
  });
  it("drops guidance for a question that no longer exists, and empty guidance", () => {
    expect(carriedGuidance([{ key: "9", guidance: g(["x"]) }, { key: "2a", guidance: g([]) }], [{ id: "a", key: "2a" }])).toEqual([]);
  });
});
