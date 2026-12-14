import { useQuery } from "@tanstack/react-query";
import { assessmentsQuery, classesQuery, papersQuery } from "@/lib/data";
import { journeyStage, type JourneyStage } from "@/lib/workflow";

/** Where the teacher's whole journey has got to (workflow.ts), or null until classes, papers and assessments have loaded. */
export function useJourney(): JourneyStage | null {
  const classes = useQuery(classesQuery);
  const papers = useQuery(papersQuery);
  const assessments = useQuery(assessmentsQuery);
  if (!classes.isSuccess || !papers.isSuccess || !assessments.isSuccess) return null;
  return journeyStage({
    classes: classes.data.length,
    students: classes.data.reduce((n, c) => n + (c.students?.[0]?.count ?? 0), 0),
    papers: papers.data.length,
    readyPapers: papers.data.filter((p) => p.status === "ready").length,
    assessments: assessments.data.length,
  });
}
