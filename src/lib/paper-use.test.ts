import { describe, expect, it } from "vitest";
import { canDeletePaper, canReplaceFiles, deleteBlocked, replaceBlocked } from "./paper-use";

describe("paper use", () => {
  it("allows replacing files and deleting a paper nobody uses", () => {
    const u = { assessments: 0, scripts: 0 };
    expect([canReplaceFiles(u), canDeletePaper(u), replaceBlocked(u), deleteBlocked(u)]).toEqual([true, true, null, null]);
  });
  it("allows replacing files on a paper that has been printed but not scanned, but not deleting it", () => {
    const u = { assessments: 1, scripts: 0 };
    expect(canReplaceFiles(u)).toBe(true);
    expect(deleteBlocked(u)).toBe("1 assessment uses this paper. Delete it first.");
  });
  it("refuses to replace files once scans have been uploaded", () => {
    expect(replaceBlocked({ assessments: 2, scripts: 28 })).toMatch(/^Scans have been uploaded for 28 students/);
    expect(deleteBlocked({ assessments: 2, scripts: 28 })).toBe("2 assessments use this paper. Delete them first.");
  });
});
