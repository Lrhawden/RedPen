import { createFileRoute, Link } from "@tanstack/react-router";
import { useSuspenseQuery } from "@tanstack/react-query";
import { useState } from "react";
import { Plus } from "lucide-react";
import { Button } from "@/components/ui/button";
import { EmptyState, PageHeader } from "@/components/AppShell";
import { ClassDialog } from "@/components/ClassDialog";
import { classesQuery, RIGOUR_OPTIONS } from "@/lib/data";
import { cn } from "@/lib/utils";

export const Route = createFileRoute("/_authenticated/classes/")({
  head: () => ({ meta: [{ title: "Classes — RedPen" }, { name: "description", content: "Your classes and students." }, { property: "og:title", content: "Classes — RedPen" }, { property: "og:description", content: "Your classes and students." }] }),
  loader: ({ context }) => context.queryClient.ensureQueryData(classesQuery),
  component: Classes,
});

function Classes() {
  const { data: classes } = useSuspenseQuery(classesQuery);
  const [open, setOpen] = useState(false);
  // The next step glows: New class when there is none, else the first class still without students.
  const add = <Button className={cn(classes.length === 0 && !open && "glow")} onClick={() => setOpen(true)}><Plus className="h-4 w-4" />New class</Button>;
  const empty = classes.find((c) => (c.students?.[0]?.count ?? 0) === 0);
  return (
    <>
      <PageHeader title="Classes" action={classes.length > 0 ? add : undefined} />
      {classes.length === 0 ? (
        <EmptyState image="classList" title="No classes yet" body="Create your first class, then add students by typing them in or pasting a list from your MIS." action={add} />
      ) : (
        <div className="grid gap-3 sm:grid-cols-2 lg:grid-cols-3">
          {classes.map((c) => (
            <Link key={c.id} to="/classes/$classId" params={{ classId: c.id }} className={cn("paper block p-5 transition-shadow hover:ring-1 hover:ring-ring", c.id === empty?.id && "glow")}>
              <p className="font-display text-xl">{c.name}</p>
              {c.id === empty?.id && <p className="text-xs font-semibold uppercase tracking-wide text-mark">Next: add its students</p>}
              <p className="mt-1 text-sm text-muted-foreground">
                {[c.year_group, `${c.students?.[0]?.count ?? 0} students`, RIGOUR_OPTIONS.find((r) => r.value === c.rigour)?.label].filter(Boolean).join(" · ")}
              </p>
            </Link>
          ))}
        </div>
      )}
      <ClassDialog open={open} onOpenChange={setOpen} />
    </>
  );
}
