import { describe, expect, it } from "vitest";
import { correctionMessages, maxSentences, maxWords, missingPasses } from "./retry";

describe("failed-pass-only retries", () => {
  it("retries only missing roles", () => {
    expect(missingPasses(["Strict", "Meaning", "Sceptic"] as const, ["Strict"])).toEqual(["Meaning", "Sceptic"]);
    expect(missingPasses(["readerA", "readerB"] as const, ["readerA", "readerB"])).toEqual([]);
  });
  it("uses a text-only correction without the original prompt or images", () => {
    const messages = correctionMessages('{"bad":true}', "answers: required");
    expect(messages).toHaveLength(1);
    expect(JSON.stringify(messages)).not.toContain("image");
    const content = messages[0]?.content;
    expect(Array.isArray(content) && content[0]?.type === "text" ? content[0].text : "").toContain('{"bad":true}');
    expect(Array.isArray(content) && content[0]?.type === "text" ? content[0].text : "").toContain("answers: required");
  });
  it("enforces output length limits", () => {
    expect(maxWords("one two three four", 3)).toBe("one two three");
    expect(maxSentences("One. Two! Three?", 2)).toBe("One. Two!");
    expect(maxSentences("Rf is the spot's distance over the solvent's. Using yours, 3 ÷ 4.5 = 0.67. Extra.", 2)).toBe("Rf is the spot's distance over the solvent's. Using yours, 3 ÷ 4.5 = 0.67.");
  });
});
