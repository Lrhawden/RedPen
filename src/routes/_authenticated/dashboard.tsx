import { ILLUSTRATIONS } from "@/lib/illustrations";
import { createFileRoute, Link, useNavigate } from "@tanstack/react-router";
import { useQuery, useSuspenseQuery } from "@tanstack/react-query";
import { NewScanBanner, useBatchesRealtime } from "@/components/EmailScans";
import { supabase } from "@/integrations/supabase/client";
import { Button } from "@/components/ui/button";
import { PageHeader } from "@/components/AppShell";
import { classesQuery, profileQuery } from "@/lib/data";

export const Route = createFileRoute("/_authenticated/dashboard")({
  head: () => ({ meta: [{ title: "Dashboard — Test-Marking" }, { name: "description", content: "Your Test-Marking overview." }, { property: "og:title", content: "Dashboard — Test-Marking" }, { property: "og:description", content: "Your Test-Marking overview." }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(classesQuery),
  component: Dashboard,
});

function Dashboard() {
  const { data: profile } = useSuspenseQuery(profileQuery);
  const { data: classes } = useSuspenseQuery(classesQuery);
  const students = classes.reduce((n, c) => n + (c.students?.[0]?.count ?? 0), 0);
  const navigate = useNavigate();
  useBatchesRealtime([["emailed_batches"]]);
  const { data: emailed = [] } = useQuery({ queryKey: ["emailed_batches"], queryFn: async () => {
    const { data } = await supabase.from("batches").select("id, assessment_id, created_at, assessments(title, papers(title))").eq("source", "email").eq("status", "received").order("created_at", { ascending: false });
    return data ?? [];
  } });
  const first = profile.full_name?.split(" ")[0];
  const steps = [
    { done: classes.length > 0, title: "Add a class", body: "Create a class and add your students.", to: "/classes" as const, image: ILLUSTRATIONS.classList },
    { done: false, title: "Add a paper", body: "Upload the question paper and mark scheme.", to: "/papers" as const, image: ILLUSTRATIONS.addTest },
    { done: false, title: "Set an assessment", body: "Link a class to a paper and scan their scripts.", to: "/assessments" as const, image: ILLUSTRATIONS.print },
  ];
  return (
    <>
      <div className="flex items-center gap-5">
        <img src={ILLUSTRATIONS.welcome} alt="" className="hidden h-24 w-24 shrink-0 rounded-2xl sm:block" />
        <div className="flex-1"><PageHeader title={`Hello${first ? `, ${first}` : ""}`} description={profile.school_name ?? undefined} /></div>
      </div>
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
      <h2 className="mb-3 mt-10 text-xl font-medium">Getting started</h2>
      <ol className="grid gap-3">
        {steps.map((s, i) => (
          <li key={s.title} className="paper flex items-center gap-4 p-4">
            <img src={s.image} alt="" className="h-16 w-16 shrink-0 rounded-xl" />
            <span className={`grid h-8 w-8 shrink-0 place-items-center rounded-full font-display ${s.done ? "bg-primary text-primary-foreground" : "bg-secondary text-secondary-foreground"}`}>{s.done ? "✓" : i + 1}</span>
            <div className="flex-1"><p className="font-medium">{s.title}</p><p className="text-sm text-muted-foreground">{s.body}</p></div>
            {!s.done && <Button asChild variant="outline" size="sm"><Link to={s.to}>Open</Link></Button>}
          </li>
        ))}
      </ol>
    </>
  );
}
