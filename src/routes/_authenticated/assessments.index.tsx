import { useState } from "react";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQueryClient, useSuspenseQuery } from "@tanstack/react-query";
import { Plus } from "lucide-react";
import { toast } from "sonner";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { Button } from "@/components/ui/button";
import { Dialog, DialogContent, DialogFooter, DialogHeader, DialogTitle } from "@/components/ui/dialog";
import { Input } from "@/components/ui/input";
import { Label } from "@/components/ui/label";
import { Select, SelectContent, SelectItem, SelectTrigger, SelectValue } from "@/components/ui/select";
import { supabase } from "@/integrations/supabase/client";
import { assessmentsQuery, classesQuery, papersQuery, profileQuery } from "@/lib/data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/assessments/")({
  head: () => ({ meta: [{ title: "Assessments — ScanMark" }, { name: "description", content: "Link a class to a paper, print sheets and upload scans." }, { property: "og:title", content: "Assessments — ScanMark" }, { property: "og:description", content: "Link a class to a paper, print sheets and upload scans." }] }),
  loader: ({ context }) => Promise.all([
    context.queryClient.ensureQueryData(assessmentsQuery),
    context.queryClient.ensureQueryData(classesQuery),
    context.queryClient.ensureQueryData(papersQuery),
    context.queryClient.ensureQueryData(profileQuery),
  ]),
  component: AssessmentsPage,
});

const PASSES = [
  { v: "standard", l: "Standard", d: "Two markers, escalating only unresolved answers." },
  { v: "thorough", l: "Thorough", d: "Several independent passes. Best accuracy." },
  { v: "quick", l: "Quick", d: "One pass per answer. Faster and cheaper." },
];

function AssessmentsPage() {
  const { data: list } = useSuspenseQuery(assessmentsQuery);
  const [open, setOpen] = useState(false);
  return (
    <>
      <PageHeader title="Assessments" description="Link a class to a paper, print sheets and upload scans." action={<Button onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New assessment</Button>} />
      {list.length === 0 ? (
        <EmptyState title="No assessments yet" body="Choose a class and a ready paper to get started." action={<Button onClick={() => setOpen(true)}>New assessment</Button>} />
      ) : (
        <div className="grid gap-3">
          {list.map((a) => (
            <Link key={a.id} to="/assessments/$assessmentId" params={{ assessmentId: a.id }} className="rounded-lg border bg-card p-4 transition-colors hover:border-ring">
              <div className="font-medium">{a.title || a.papers?.title}</div>
              <div className="text-sm text-muted-foreground">{a.classes?.name} · {a.papers?.title} · {new Date(a.created_at).toLocaleDateString("en-GB")}</div>
            </Link>
          ))}
        </div>
      )}
      <NewAssessment open={open} onOpenChange={setOpen} />
    </>
  );
}

function NewAssessment({ open, onOpenChange }: { open: boolean; onOpenChange: (o: boolean) => void }) {
  const qc = useQueryClient();
  const navigate = useNavigate();
  const { data: classes } = useSuspenseQuery(classesQuery);
  const { data: papers } = useSuspenseQuery(papersQuery);
  const { data: profile } = useSuspenseQuery(profileQuery);
  const ready = papers.filter((p) => p.status === "ready");
  const [classId, setClassId] = useState("");
  const [paperId, setPaperId] = useState("");
  const [title, setTitle] = useState("");
  const [passes, setPasses] = useState(profile.default_passes);
  const [modelProfile, setModelProfile] = useState(profile.default_model_profile);
  const [busy, setBusy] = useState(false);

  async function create(e: React.FormEvent) {
    e.preventDefault();
    if (!classId || !paperId) return;
    setBusy(true);
    const { data, error } = await supabase.from("assessments")
      .insert({ teacher_id: profile.id, class_id: classId, paper_id: paperId, title: title.trim() || null, passes, model_profile: modelProfile })
      .select("id").single();
    setBusy(false);
    if (error || !data) { toast.error("Couldn't create the assessment."); return; }
    qc.invalidateQueries({ queryKey: ["assessments"] });
    onOpenChange(false);
    navigate({ to: "/assessments/$assessmentId", params: { assessmentId: data.id } });
  }

  return (
    <Dialog open={open} onOpenChange={onOpenChange}>
      <DialogContent className="max-w-xl">
        <DialogHeader><DialogTitle className="font-display text-2xl font-medium">New assessment</DialogTitle></DialogHeader>
        <form onSubmit={create} className="grid gap-4">
          <div className="grid gap-1.5"><Label>Class</Label>
            <Select value={classId} onValueChange={setClassId}><SelectTrigger><SelectValue placeholder={classes.length ? "Choose a class" : "Add a class first"} /></SelectTrigger>
              <SelectContent>{classes.map((c) => <SelectItem key={c.id} value={c.id}>{c.name}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="grid gap-1.5"><Label>Paper</Label>
            <Select value={paperId} onValueChange={(v) => { setPaperId(v); if (!title) setTitle(ready.find((p) => p.id === v)?.title ?? ""); }}>
              <SelectTrigger><SelectValue placeholder={ready.length ? "Choose a ready paper" : "No papers are ready yet"} /></SelectTrigger>
              <SelectContent>{ready.map((p) => <SelectItem key={p.id} value={p.id}>{p.title}</SelectItem>)}</SelectContent></Select>
          </div>
          <div className="grid gap-1.5"><Label htmlFor="at">Title</Label><Input id="at" value={title} onChange={(e) => setTitle(e.target.value)} placeholder="Year 10 mock — Physics 1" /></div>
          <div className="grid gap-1.5"><Label>Model profile</Label><Select value={modelProfile} onValueChange={setModelProfile}><SelectTrigger><SelectValue /></SelectTrigger><SelectContent><SelectItem value="economy">Economy — selective second reads</SelectItem><SelectItem value="premium">Premium — two readers throughout</SelectItem></SelectContent></Select></div>
          <fieldset><legend className="mb-2 text-sm font-medium">Marking mode</legend>
            <div className="grid gap-2 sm:grid-cols-3" role="radiogroup">
              {PASSES.map((o) => (
                <button key={o.v} type="button" role="radio" aria-checked={passes === o.v} onClick={() => setPasses(o.v)}
                  className={cn("rounded-lg border p-3 text-left", passes === o.v ? "border-primary bg-accent ring-1 ring-primary" : "bg-card hover:border-ring")}>
                  <div className="font-medium">{o.l}</div><div className="text-sm text-muted-foreground">{o.d}</div>
                </button>
              ))}
            </div>
          </fieldset>
          <DialogFooter><Button type="submit" disabled={busy || !classId || !paperId}>Create</Button></DialogFooter>
        </form>
      </DialogContent>
    </Dialog>
  );
}
