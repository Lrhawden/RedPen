import { ILLUSTRATIONS } from "@/lib/illustrations";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { NewScanBanner, useBatchesRealtime } from "@/components/EmailScans";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/AppShell";
import { assessmentsQuery, classesQuery, papersQuery, profileQuery } from "@/lib/data";
import { NextStep } from "@/components/NextStep";
import { dashboardNextStep } from "@/lib/next-step";
import { JOURNEY, STAGE_PAGE, journeyStage, stageDone } from "@/lib/workflow";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — RedPen" }, { name: "description", content: "Your RedPen overview." }, { property: "og:title", content: "Dashboard — RedPen" }, { property: "og:description", content: "Your RedPen overview." }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(classesQuery),
  component: Dashboard,
});

function Dashboard() {
  const { data: profile } = useSuspenseQuery(profileQuery);
  const { data: classes } = useSuspenseQuery(classesQuery);
  const students = classes.reduce((n, c) => n + (c.students?.[0]?.count ?? 0), 0);
  const navigate = useNavigate();
  const { data: papers = [], isSuccess: papersLoaded } = useQuery(papersQuery);
  const { data: assessments = [], isSuccess: assessmentsLoaded } = useQuery(assessmentsQuery);
  const readyPapers = papers.filter((p) => p.status === "ready").length;
  useBatchesRealtime([["emailed_batches"]]);
  const { data: emailed = [] } = useQuery({ queryKey: ["emailed_batches"], queryFn: async () => {
    const { data } = await supabase.from("batches").select("id, assessment_id, created_at, assessments(title, papers(title))").eq("source", "email").eq("status", "received").order("created_at", { ascending: false });
    return data ?? [];
  } });
  const first = profile.full_name?.split(" ")[0];
  // The whole journey in order (workflow.ts): done steps ticked, the one to do now glowing.
  const stage = journeyStage({ classes: classes.length, students, papers: papers.length, readyPapers, assessments: assessments.length });
  const PICTURE = { class: ILLUSTRATIONS.classList, students: ILLUSTRATIONS.classList, paper: ILLUSTRATIONS.addTest, answerKey: ILLUSTRATIONS.markScheme, assessment: ILLUSTRATIONS.print };
  return (
    <>
      <div className="flex items-center gap-5">
        <img src={ILLUSTRATIONS.welcome} alt="" className="hidden h-24 w-24 shrink-0 object-contain sm:block" />
        <div className="flex-1"><PageHeader title={`Hello${first ? `, ${first}` : ""}`} description={profile.school_name ?? undefined} /></div>
      </div>
      {/* While the teacher is getting started, the steps below carry the next step (one glow, not two). */}
      {papersLoaded && assessmentsLoaded && stage === "carryOn" && <NextStep step={dashboardNextStep({ classes: classes.length, students, papers: papers.length, readyPapers, assessments: assessments.length })} />}
      {emailed.length > 0 && (
        <div className="mb-6 grid gap-2">
          {emailed.map((b) => (
            <NewScanBanner key={b.id} onProcess={() => navigate({ to: "/assessments/$assessmentId", params: { assessmentId: b.assessment_id }, search: { tab: "scans", process: b.id } })} />
          ))}
        </div>
      )}
      <div className="grid gap-4 sm:grid-cols-2">
        <div className="paper p-5"><p className="text-sm text-muted-foreground">Classes</p><p className="mt-1 font-display text-4xl">{classes.length}</p></div>
        <div className="paper p-5"><p className="text-sm text-muted-foreground">Students</p><p className="mt-1 font-display text-4xl">{students}</p></div>
      </div>
      {papersLoaded && assessmentsLoaded && stage !== "carryOn" && <>
      <h2 className="mb-3 mt-10 text-xl font-medium">Getting started</h2>
      <ol className="grid gap-3">
        {JOURNEY.map((s, i) => {
          const done = stageDone(s.stage, stage);
          const now = s.stage === stage;
          return (
            <li key={s.stage} className={cn("paper flex items-center gap-4 p-4", now && "glow", !done && !now && "opacity-70")}>
              <img src={PICTURE[s.stage]} alt="" className="hidden h-16 w-16 shrink-0 object-contain sm:block" />
              <span className={cn("grid h-8 w-8 shrink-0 place-items-center rounded-full font-display", done ? "bg-primary text-primary-foreground" : now ? "bg-mark text-mark-foreground" : "bg-secondary text-secondary-foreground")}>{done ? "✓" : i + 1}</span>
              <div className="flex-1">
                {now && <p className="text-xs font-semibold uppercase tracking-wide text-mark">Do this next</p>}
                <p className="font-medium">{s.title}</p><p className="text-sm text-muted-foreground">{s.body}</p>
              </div>
              {now && <Button asChild size="sm"><Link to={STAGE_PAGE[s.stage]}>Start</Link></Button>}
            </li>
          );
        })}
      </ol>
      </>}
    </>
  );
}
