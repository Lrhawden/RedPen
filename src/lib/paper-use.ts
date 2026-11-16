/**
 * What may be done to a paper given how it is used. Pure.
 *
 * Setting a paper up again replaces its questions, and deleting a question deletes every student
 * answer to it, so files can be replaced only while no scans have been uploaded against the paper.
 * Printed papers are not affected: their QR codes hold only the assessment, the student and the page.
 * A paper can be deleted only when no assessment uses it (the database refuses otherwise).
 */
export interface PaperUse { assessments: number; scripts: number }

export const canReplaceFiles = (u: PaperUse) => u.scripts === 0;
export const canDeletePaper = (u: PaperUse) => u.assessments === 0;

const n = (count: number, one: string, many: string) => `${count} ${count === 1 ? one : many}`;

/** Why the files cannot be replaced, or null when they can. */
export function replaceBlocked(u: PaperUse): string | null {
  return canReplaceFiles(u) ? null : `Scans have been uploaded for ${n(u.scripts, "student", "students")} on this paper, and setting it up again would delete their answers. Correct the questions and mark scheme on the Answer key tab instead, or make a new paper.`;
}

/** Why the paper cannot be deleted, or null when it can. */
export function deleteBlocked(u: PaperUse): string | null {
  return canDeletePaper(u) ? null : `${n(u.assessments, "assessment uses", "assessments use")} this paper. Delete ${u.assessments === 1 ? "it" : "them"} first.`;
}
