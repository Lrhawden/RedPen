/** Single source for the privacy page and the DPIA summary PDF. */
export const PRIVACY_UPDATED = "10 November 2026";
export const CONTACT = "L Hawden — scirevisionlm@gmail.com";
export interface Section { title: string; items: string[] }
export const PRIVACY_SECTIONS: Section[] = [
  { title: "What Test-Marking processes and why", items: [
    "Teacher accounts (name, school, email) so you can sign in and keep your work private.",
    "Class lists (student names, optional candidate numbers and optional reading ages) so scripts can be matched to students and returned. A reading age, if set, is sent with the student's feedback request, without their name, so feedback is written in language they can read.",
    "Scans of students' written answers, cut into per-question images for template papers or overlapping page sections for answer booklets, so the handwriting can be read and marked.",
    "Transcriptions, marks, feedback and teacher corrections, so teachers can review marking and return feedback.",
    "Only if a teacher turns on 'Suggest names with AI' in Settings (off by default): the top strip of a scanned front page is sent to the AI to read the handwritten name, so the app can suggest which student a paper not printed by Test-Marking belongs to. The class list is never sent, the strip is not stored, and the teacher confirms every match.",
    "When a teacher settles a mark, other students' answers to the same question (never their names) may be compared with it by an AI check, so the same mark can be offered for the same answer.",
    "Class examiner reports, if a teacher asks for one: the class's marks per question, the markers' reasons and a few anonymous sample answers are sent, without any names, so the report can describe how the class did.",
    "For tests a teacher has already marked by hand: the teacher's own marks as read from the scans, the teacher's description of how they mark, and short descriptions of marks they corrected (never the student's words), so their marks can be read reliably on later tests.",
    "The lawful basis is the school's public task of educating and assessing students. The school is the data controller.",
  ] },
  { title: "Who processes the data", items: [
    "Supabase (database, file storage and sign-in): stores all of the above in private storage. Each teacher can only reach their own data.",
    "Anthropic (Claude AI models) receives requests directly from Test-Marking. Readers receive per-question answer images or overlapping page sections, and question numbers. Pages printed by Test-Marking are sent without their identity header and footer; pages not printed by Test-Marking are sent whole, and are also sent once, with the question numbers only, to put them in order; they do not receive mark schemes. Markers receive transcriptions, questions, mark schemes and guidance, with answer images where needed.",
    "Test-Marking has no separate data-retention arrangement with Anthropic, so Anthropic's standard commercial API terms on retention and model training apply. If one Claude model declines a request on safety grounds, Anthropic may answer it with another of its own models. The operator must confirm those terms before using real student data.",
    "Postmark, only if the school uses scan by email: it receives the emailed scan and passes it straight to Test-Marking.",
    "Hosting region: to be confirmed with the operator before use with real student data.",
  ] },
  { title: "Student names and AI", items: [
    "Class lists and student identity fields are not included in AI requests. The one exception is opt-in: a teacher who turns on 'Suggest names with AI' sends the top strip of front pages so the handwritten name can be read; the class list itself is still never sent. Test-Marking-generated identity bands are removed from the page sections sent for reading. Pages not printed by Test-Marking are sent whole, so a page that shows a student's name must be left out or have the name covered before it is uploaded. Template regions must exclude identity boxes.",
    "A name written inside an answer area, or anywhere on a page not printed by Test-Marking, could still be visible to the AI. Teachers must check pages for personal details before processing. Readers are instructed not to copy personal details, and matching student names are removed from returned transcriptions before saving.",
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
  { risk: "Student identity reaches the AI provider", mitigation: "Identity fields are excluded, booklet identity bands are removed, and teachers check answer areas for personal details. Matching names are removed from returned transcriptions; this cannot remove a name already visible inside an answer image." },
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
