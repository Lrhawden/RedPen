CREATE TABLE public.pilot_reports (
  id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
  teacher_id uuid NOT NULL DEFAULT auth.uid() REFERENCES public.profiles(id) ON DELETE CASCADE,
  assessment_id uuid NOT NULL REFERENCES public.assessments(id) ON DELETE CASCADE,
  stats jsonb NOT NULL DEFAULT '{}'::jsonb,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT SELECT, INSERT, DELETE ON public.pilot_reports TO authenticated;
GRANT ALL ON public.pilot_reports TO service_role;
ALTER TABLE public.pilot_reports ENABLE ROW LEVEL SECURITY;
CREATE POLICY "own pilot reports read" ON public.pilot_reports FOR SELECT TO authenticated USING (teacher_id = auth.uid());
CREATE POLICY "own pilot reports insert" ON public.pilot_reports FOR INSERT TO authenticated
  WITH CHECK (teacher_id = auth.uid() AND EXISTS (SELECT 1 FROM public.assessments a WHERE a.id = assessment_id AND a.teacher_id = auth.uid()));
CREATE POLICY "own pilot reports delete" ON public.pilot_reports FOR DELETE TO authenticated USING (teacher_id = auth.uid());
CREATE INDEX pilot_reports_assessment_idx ON public.pilot_reports (assessment_id, created_at DESC);