-- Typed answers: a student who struggles to write completes a test by typing into its answer boxes,
-- either on a page in RedPen opened from a link (/t/<token>) or in a fillable PDF that is emailed back and
-- uploaded by the teacher. Typed answers skip handwriting reading and go straight to marking.
-- One link per student per assessment; the student page and the fillable PDF use the same token.
-- Students never sign in: the token is the only key, and every student-facing read and write goes
-- through server functions with the service role (src/lib/typed.functions.ts).
-- Run once in the Supabase SQL editor, after 0027.

-- A typed answer is exactly what the student wrote: no reader, no misread.
alter table public.answers drop constraint if exists answers_reading_status_check;
alter table public.answers add constraint answers_reading_status_check
  check (reading_status in ('pending','agree','single','unclear','differ','illegible','not_found','teacher','blank_auto','typed'));

-- Where a script came from: scanned pages, or answers typed by the student.
alter table public.scripts add column if not exists source text not null default 'scan';
alter table public.scripts drop constraint if exists scripts_source_check;
alter table public.scripts add constraint scripts_source_check check (source in ('scan','typed'));

create table if not exists public.typed_links (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid not null references public.students(id) on delete cascade,
  token text not null unique check (length(token) >= 24),
  -- {"<question id>": "typed text"}, saved as the student types, kept after hand-in.
  draft jsonb not null default '{}',
  -- 'link' (typed on the page) or 'pdf' (fillable PDF uploaded by the teacher).
  submitted_via text check (submitted_via in ('link','pdf')),
  submitted_at timestamptz,
  script_id uuid references public.scripts(id) on delete set null,
  opened_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (assessment_id, student_id)
);
create index if not exists typed_links_assessment_idx on public.typed_links (assessment_id);

grant select, delete on public.typed_links to authenticated;
grant all on public.typed_links to service_role;
alter table public.typed_links enable row level security;
drop policy if exists "own typed links read" on public.typed_links;
create policy "own typed links read" on public.typed_links for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "own typed links delete" on public.typed_links;
create policy "own typed links delete" on public.typed_links for delete to authenticated using (teacher_id = auth.uid());
-- Same private-preview rule as every other table (0014).
drop policy if exists "Private preview admins only" on public.typed_links;
create policy "Private preview admins only" on public.typed_links as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
