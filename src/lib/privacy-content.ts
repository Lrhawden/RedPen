/** Single source for the privacy page and the DPIA summary PDF. */
export const PRIVACY_UPDATED = "10 November 2026";
export const CONTACT = "L Hawden — scirevisionlm@gmail.com";
export interface Section { title: string; items: string[] }
export const PRIVACY_SECTIONS: Section[] = [
  { title: "What ScanMark processes and why", items: [
    "Teacher accounts (name, school, email) so you can sign in and keep your work private.",
    "Class lists (student names and optional candidate numbers) so scripts can be matched to students and returned.",
    "Scans of students' written answers, cut into per-question images for template papers or overlapping page sections for answer booklets, so the handwriting can be read and marked.",
    "Transcriptions, marks, feedback and teacher corrections, so teachers can review marking and return feedback.",
    "The lawful basis is the school's public task of educating and assessing students. The school is the data controller.",
  ] },
  { title: "Who processes the data", items: [
    "Supabase (database, file storage and sign-in): stores all of the above in private storage. Each teacher can only reach their own data.",
    "Anthropic (Claude AI models) receives requests directly from ScanMark. Readers receive per-question answer images or overlapping page sections, and question numbers. Pages printed by ScanMark are sent without their identity header and footer; pages not printed by ScanMark are sent whole; they do not receive mark schemes. Markers receive transcriptions, questions, mark schemes and guidance, with answer images where needed.",
    "ScanMark has no separate data-retention arrangement with Anthropic, so Anthropic's standard commercial API terms on retention and model training apply. If one Claude model declines a request on safety grounds, Anthropic may answer it with another of its own models. The operator must confirm those terms before using real student data.",
    "Postmark, only if the school uses scan by email: it receives the emailed scan and passes it straight to ScanMark.",
    "Hosting region: to be confirmed with the operator before use with real student data.",
  ] },
  { title: "Student names and AI", items: [
    "Class lists and student identity fields are not included in AI requests. ScanMark-generated identity bands are removed from the page sections sent for reading. Pages not printed by ScanMark are sent whole, so a page that shows a student's name must be left out or have the name covered before it is uploaded. Template regions must exclude identity boxes.",
    "A name written inside an answer area, or anywhere on a page not printed by ScanMark, could still be visible to the AI. Teachers must check pages for personal details before processing. Readers are instructed not to copy personal details, and matching student names are removed from returned transcriptions before saving.",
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
  const [{ default: reg }, { default: bold }] = await Promise.all([import("@/assets/NotoSans-Regular.ttf?url"), import("@/assets/NotoSans-Bold.ttf?url")]);
  const b64 = async (u: string) => { const b = new Uint8Array(await (await fetch(u)).arrayBuffer()); let s = ""; for (let i = 0; i < b.length; i += 0x8000) s += String.fromCharCode(...b.subarray(i, i + 0x8000)); return btoa(s); };
  const doc = new jsPDF({ unit: "mm", format: "a4" });
  doc.addFileToVFS("R.ttf", await b64(reg)); doc.addFont("R.ttf", "Noto", "normal");
  doc.addFileToVFS("B.ttf", await b64(bold)); doc.addFont("B.ttf", "Noto", "bold");
  let y = 20; const M = 18, W = 174;
  const need = (h: number) => { if (y + h > 280) { doc.addPage(); y = 20; } };
  const para = (t: string, size = 10, style: "normal" | "bold" = "normal", indent = 0) => {
    doc.setFont("Noto", style); doc.setFontSize(size);
    const lines = doc.splitTextToSize(t, W - indent) as string[]; need(lines.length * size * 0.45 + 2);
    doc.text(lines, M + indent, y); y += lines.length * size * 0.45 + 2;
  };
  para("ScanMark — DPIA summary", 18, "bold"); para(`For the school's data protection officer · ${PRIVACY_UPDATED}`, 9); y += 4;
  for (const s of PRIVACY_SECTIONS) { y += 2; para(s.title, 12, "bold"); for (const i of s.items) para(`•  ${i}`, 10, "normal", 2); }
  y += 2; para("Risks and how they are reduced", 12, "bold");
  for (const r of DPIA_RISKS) { para(r.risk, 10, "bold", 2); para(r.mitigation, 10, "normal", 4); }
  return new Uint8Array(doc.output("arraybuffer"));
}
