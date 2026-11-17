/** Single source for the privacy page and the DPIA summary PDF. */
export const PRIVACY_UPDATED = "17 November 2026";
export const CONTACT = "L Hawden — scirevisionlm@gmail.com";
export interface Section { title: string; items: string[] }
export const PRIVACY_SECTIONS: Section[] = [
  { title: "What Test-Marking processes and why", items: [
    "Teacher accounts (name, school, email) so you can sign in and keep your work private.",
    "Class lists (student names, optional candidate numbers and optional reading ages) so scripts can be matched to students and returned. A reading age, if set, is sent with the student's feedback request, without their name, so feedback is written in language they can read.",
    "Scans of students' written answers, cut into per-question images for template papers or overlapping page sections for answer booklets, so the handwriting can be read and marked. The original scans stay in Test-Marking's storage and are never sent to the AI.",
    "Transcriptions, marks, feedback and teacher corrections, so teachers can review marking and return feedback.",
    "When a teacher settles a mark, other students' answers to the same question (never their names) may be compared with it by an AI check, so the same mark can be offered for the same answer.",
    "Class examiner reports, if a teacher asks for one: the class's marks per question, the markers' reasons and a few anonymous sample answers are sent, without any names, so the report can describe how the class did.",
    "For tests a teacher has already marked by hand: the teacher's own marks as read from the scans, the teacher's description of how they mark, and short descriptions of marks they corrected (never the student's words), so their marks can be read reliably on later tests.",
    "The lawful basis is the school's public task of educating and assessing students. The school is the data controller.",
  ] },
  { title: "Who processes the data", items: [
    "Supabase (database, file storage and sign-in): stores all of the above in private storage. Each teacher can only reach their own data.",
    "Anthropic (Claude AI models) receives requests directly from Test-Marking. It never receives a student's name, class list, candidate number, code or any other identifier: answers reach it pseudonymised, and only Test-Marking's database can link an answer back to a student. Readers receive per-question answer images or overlapping page sections, and question numbers; they do not receive mark schemes. Markers receive transcriptions, questions, mark schemes and guidance, with answer images where needed.",
    "Test-Marking has no separate data-retention arrangement with Anthropic, so Anthropic's standard commercial API terms on retention and model training apply. If one Claude model declines a request on safety grounds, Anthropic may answer it with another of its own models. The operator must confirm those terms before using real student data.",
    "Postmark, only if the school uses scan by email: it receives the emailed scan and passes it straight to Test-Marking.",
    "Hosting region: to be confirmed with the operator before use with real student data.",
  ] },
  { title: "Keeping students unidentifiable to the AI", items: [
    "Students are known on paper by a short code. Papers printed by Test-Marking carry the student's code and a QR code on every page, never their name; the name is printed only on the cover sheet, which is used to sort the pages and is never sent to the AI. The cover sheet tells students not to write their name anywhere on their paper.",
    "Students often write their name on the front of the paper anyway. On the paper's front pages (page 1 and the first page with answer spaces), every mark a student made outside the answer boxes is whited out before any image is made for the AI, and answer boxes are not widened there to take in nearby writing. A front page that cannot be cleaned is sent only as its answer boxes.",
    "Papers read as whole pages (no question paper uploaded) cannot be cleaned this way, so each student's first page is never sent to the AI: its questions are left for the teacher to mark.",
    "The AI is never asked to read a name or to put a student's pages in order. Pages are matched to students by their QR codes, by the print on the page, or by the teacher choosing the name from a close-up shown only in their own browser.",
    "A name written inside an answer box could still be seen by the AI. Readers are told not to copy personal details, and the student's own name is removed from any transcription before it is saved.",
    "No images, transcriptions or prompts are written to logs. Only usage figures (tokens, time, cost) are recorded.",
  ] },
  { title: "How long data is kept", items: [
    "Scans and answer images are deleted automatically after the teacher's retention period (90 days unless changed in Settings), or 30 days after an assessment is archived, whichever comes first.",
    "Marks, transcriptions and feedback are kept until the teacher deletes the assessment, class or student.",
    "Deleting a student, class, assessment or paper deletes its files as well.",
  ] },
  { title: "Rights and contact", items: [
    "Requests to see, correct or delete a student's data go through the school, as data controller.",
    CONTACT,
  ] },
];
export const DPIA_RISKS: { risk: string; mitigation: string }[] = [
  { risk: "One teacher sees another teacher's students", mitigation: "Every record and file is tied to its teacher; access rules enforced by the database are tested on each release." },
  { risk: "Student identity reaches the AI provider", mitigation: "Answers are pseudonymised: no name, code or identifier is sent, printed papers carry a code instead of a name, writing outside the answer boxes on front pages is whited out, a whole-page paper's first page is never sent, and the AI never reads names or orders pages. Automated tests stop any release that would send an original scan or a name. The remaining risk is a name written inside an answer box; the student's name is removed from transcriptions, but not from the image." },
  { risk: "AI marks incorrectly", mitigation: "Up to three independent markers plus a referee; uncertain or disputed answers are flagged for the teacher, who has the final say." },
  { risk: "Data kept longer than needed", mitigation: "Automatic daily deletion of scans; teacher-set retention period." },
  { risk: "Scans emailed by the wrong person", mitigation: "Only the teacher's own address or school domains they approve are accepted; others are refused." },
];

export async function dpiaPdf(): Promise<Uint8Array> {
  const { jsPDF } = await import("jspdf");
  const [{ PDF_FONT }, { addPdfFonts }] = await Promise.all([import("./pdf-fonts"), import("./pdf-fonts.browser")]);
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  await addPdfFonts(doc);
  let y = 20; const M = 18, W = 174;
  const need = (h: number) => { if (y + h > 280) { doc.addPage(); y = 20; } };
  const para = (t: string, size = 10, style: "normal" | "bold" = "normal", indent = 0) => {
    doc.setFont(PDF_FONT, style); doc.setFontSize(size);
    const lines = doc.splitTextToSize(t, W - indent) as string[]; need(lines.length * size * 0.45 + 2);
    doc.text(lines, M + indent, y); y += lines.length * size * 0.45 + 2;
  };
  para("Test-Marking — DPIA summary", 18, "bold"); para(`For the school's data protection officer · ${PRIVACY_UPDATED}`, 9); y += 4;
  for (const s of PRIVACY_SECTIONS) { y += 2; para(s.title, 12, "bold"); for (const i of s.items) para(`•  ${i}`, 10, "normal", 2); }
  y += 2; para("Risks and how they are reduced", 12, "bold");
  for (const r of DPIA_RISKS) { para(r.risk, 10, "bold", 2); para(r.mitigation, 10, "normal", 4); }
  return new Uint8Array(doc.output("arraybuffer"));
}
