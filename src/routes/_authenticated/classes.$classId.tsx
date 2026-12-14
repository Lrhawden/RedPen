import { NextStep } from "@/components/NextStep";
import { useServerFn } from "@tanstack/react-start";
import { purgeDeletedFiles } from "@/lib/jobs.functions";
import { createFileRoute, Link, notFound, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { toast } from "sonner";
import { ArrowLeft, Pencil, Plus, Trash2, Upload } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { ClassDialog } from "@/components/ClassDialog";
import { ConfirmDelete } from "@/components/ConfirmDelete";
import { ImportStudents } from "@/components/ImportStudents";
import { StudentDialog } from "@/components/StudentDialog";
import { supabase } from "@/integrations/supabase/client";
import { classQuery, RIGOUR_OPTIONS, studentsQuery, type Student } from "@/lib/data";
import { formatReadingAge } from "@/lib/reading-age";
import { studentCodes } from "@/lib/anonymity";
import { cn } from "@/lib/utils";
import { useJourney } from "@/hooks/use-journey";

export const Route = createFileRoute("/_authenticated/classes/$classId")({
  head: () => ({ meta: [{ title: "Class — RedPen" }, { name: "description", content: "Students in this class." }, { property: "og:title", content: "Class — RedPen" }, { property: "og:description", content: "Students in this class." }] }),
  loader: async ({ context, params }) => {
    const c = await context.queryClient.ensureQueryData(classQuery(params.classId));
    if (!c) throw notFound();
    await context.queryClient.ensureQueryData(studentsQuery(params.classId));
  },
  notFoundComponent: () => <EmptyState image="notFound" title="Class not found" body="It may have been deleted." action={<Button asChild variant="outline"><Link to="/classes">Back to classes</Link></Button>} />,
  component: ClassDetail,
});

function ClassDetail() {
  const { classId } = Route.useParams();
  const { data: cls } = useSuspenseQuery(classQuery(classId));
  const { data: students } = useSuspenseQuery(studentsQuery(classId));
  const codes = studentCodes(students.map((s) => s.id));
  const journey = useJourney();
  const qc = useQueryClient();
  const navigate = useNavigate();
  const [editClass, setEditClass] = useState(false);
  const [importOpen, setImportOpen] = useState(false);
  const [studentOpen, setStudentOpen] = useState(false);
  const [editing, setEditing] = useState<Student | null>(null);
  const purge = useServerFn(purgeDeletedFiles);
  const [shown, setShown] = useState(100);
  if (!cls) return null;
  const rigour = RIGOUR_OPTIONS.find((r) => r.value === cls.rigour);

  async function deleteClass() {
    const { error } = await supabase.from("classes").delete().eq("id", classId);
    if (error) { toast.error("Couldn't delete. Please try again."); return; }
    toast.success("Class deleted");
    void purge().catch(() => {});
    qc.invalidateQueries({ queryKey: ["classes"] });
    navigate({ to: "/classes" });
  }
  async function deleteStudent(s: Student) {
    const { error } = await supabase.from("students").delete().eq("id", s.id);
    if (error) { toast.error("Couldn't delete the student."); return; }
    void purge().catch(() => {});
    qc.invalidateQueries({ queryKey: ["students", classId] });
    qc.invalidateQueries({ queryKey: ["classes"] });
  }

  return (
    <>
      <Link to="/classes" className="mb-4 inline-flex items-center gap-1 text-sm text-muted-foreground hover:text-foreground"><ArrowLeft className="h-4 w-4" />Classes</Link>
      <PageHeader
        title={cls.name}
        description={[cls.year_group, rigour?.label, cls.reading_age != null ? `Reading age ${formatReadingAge(cls.reading_age)}` : null].filter(Boolean).join(" · ")}
        action={
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setEditClass(true)}><Pencil className="h-4 w-4" />Edit</Button>
            <ConfirmDelete
              trigger={<Button variant="outline" size="sm"><Trash2 className="h-4 w-4" />Delete</Button>}
              title={`Delete ${cls.name}?`}
              body="This removes the class and all its students. This can't be undone."
              onConfirm={deleteClass}
            />
          </div>
        }
      />
      <div className="mb-4 flex flex-wrap items-center justify-between gap-3">
        <h2 className="text-xl font-medium">Students <span className="text-muted-foreground">({students.length})</span></h2>
        {students.length > 0 && (
          <div className="flex gap-2">
            <Button variant="outline" size="sm" onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" />Import</Button>
            <Button size="sm" onClick={() => { setEditing(null); setStudentOpen(true); }}><Plus className="h-4 w-4" />Add student</Button>
          </div>
        )}
      </div>
      {students.length > 0 && journey && <NextStep step={journey === "paper" || journey === "answerKey"
        ? { image: "addTest", title: journey === "paper" ? "Next, add a paper" : "Next, check your paper's answer key", body: journey === "paper" ? "Upload the mark scheme and, ideally, the question paper. Every question is listed for you to check." : "Tick each question as checked and mark the paper ready. Then this class can sit it.", to: "/papers", action: "Go to papers" }
        : { image: "print", title: "Set an assessment for this class", body: "Choose a ready paper, then print a personalised paper for every student.", to: "/assessments", action: "Go to assessments" }} />}
      {students.length === 0 ? (
        <EmptyState
          image="classList"
          title="No students yet"
          body="Paste a list from your MIS or a spreadsheet, or add students one at a time."
          action={<div className="flex flex-wrap justify-center gap-2"><Button className={cn(!importOpen && !studentOpen && "glow")} onClick={() => setImportOpen(true)}><Upload className="h-4 w-4" />Paste or upload a list</Button><Button variant="outline" onClick={() => { setEditing(null); setStudentOpen(true); }}>Add one student</Button></div>}
        />
      ) : (
        <div className="paper overflow-x-auto">
          <table className="w-full text-sm">
            <thead className="text-left text-xs text-muted-foreground">
              <tr><th className="px-4 py-3 font-medium">Last name</th><th className="px-4 py-3 font-medium">First name</th><th className="px-4 py-3 font-medium" title="Printed on every page of a student's paper in place of their name">Code</th><th className="px-4 py-3 font-medium">Candidate no.</th><th className="px-4 py-3 font-medium">Reading age</th><th className="w-24" /></tr>
            </thead>
            <tbody>
              {students.slice(0, shown).map((s) => (
                <tr key={s.id} className="border-t">
                  <td className="px-4 py-2.5 font-medium">{s.last_name}</td>
                  <td className="px-4 py-2.5">{s.first_name}</td>
                  <td className="px-4 py-2.5 font-mono text-xs">{codes.get(s.id)}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{s.candidate_number ?? "—"}</td>
                  <td className="px-4 py-2.5 text-muted-foreground">{s.reading_age != null ? formatReadingAge(s.reading_age) : cls.reading_age != null ? <span title="The class's reading age">{formatReadingAge(cls.reading_age)} (class)</span> : "—"}</td>
                  <td className="px-2 py-1.5 text-right">
                    <Button variant="ghost" size="icon" aria-label={`Edit ${s.first_name}`} onClick={() => { setEditing(s); setStudentOpen(true); }}><Pencil className="h-4 w-4" /></Button>
                    <ConfirmDelete
                      trigger={<Button variant="ghost" size="icon" aria-label={`Delete ${s.first_name}`}><Trash2 className="h-4 w-4" /></Button>}
                      title={`Remove ${s.first_name} ${s.last_name}?`}
                      body="Their scripts, marks and scans are deleted too."
                      onConfirm={() => deleteStudent(s)}
                    />
                  </td>
                </tr>
              ))}
            </tbody>
          </table>
          {students.length > shown && <div className="border-t p-3"><Button variant="outline" size="sm" onClick={() => setShown((n) => n + 100)}>Show more ({students.length - shown} left)</Button></div>}
        </div>
      )}
      <ClassDialog open={editClass} onOpenChange={setEditClass} initial={cls} />
      <ImportStudents open={importOpen} onOpenChange={setImportOpen} classId={classId} existing={students} />
      <StudentDialog open={studentOpen} onOpenChange={setStudentOpen} classId={classId} initial={editing} />
    </>
  );
}
