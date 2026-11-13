-- Class examiner reports: once a class set is marked, a short report on how the class did on each
-- question, in the style of an exam board's examiner report, to help the teacher plan teaching.
-- Written by the examiner_report job; one report per assessment, replaced when rewritten.
-- Run once in the Supabase SQL editor, after 0022.

alter table public.ai_jobs drop constraint if exists ai_jobs_kind_check;
alter table public.ai_jobs add constraint ai_jobs_kind_check
  check (kind in ('extract_paper','expand_scheme','propose_regions','read_page','mark_script','referee','feedback','write_breakdown','examiner_report'));

create table if not exists public.examiner_reports (
  assessment_id uuid primary key references public.assessments(id) on delete cascade,
  teacher_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  job_id uuid references public.ai_jobs(id) on delete set null,
  -- {"overview": "", "questions": [{"number": "", "stats": {...}, "summary": "", "did_well": "", "errors": "", "teaching": ""}], "next_steps": [""]}
  content jsonb,
  scripts_count int not null default 0,
  updated_at timestamptz not null default now()
);
grant select, delete on public.examiner_reports to authenticated;
grant all on public.examiner_reports to service_role;
alter table public.examiner_reports enable row level security;
drop policy if exists "own examiner reports read" on public.examiner_reports;
create policy "own examiner reports read" on public.examiner_reports for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "own examiner reports delete" on public.examiner_reports;
create policy "own examiner reports delete" on public.examiner_reports for delete to authenticated using (teacher_id = auth.uid());
-- Same private-preview rule as every other table (0014).
drop policy if exists "Private preview admins only" on public.examiner_reports;
create policy "Private preview admins only" on public.examiner_reports as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
