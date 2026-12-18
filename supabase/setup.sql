-- ScanMark: one-off setup for a fresh Supabase project.
-- Paste the whole file into the Supabase SQL Editor and press Run. It runs as a
-- single transaction, so if anything fails nothing is left half-applied.
-- Generated from drizzle/migrations/ (0000-0018 and 0020-0030), unchanged, plus the two
-- things the original host set up outside the migrations (pg_net and the storage
-- buckets) and this project's own admin list at the end.
begin;

-- 1. Prerequisites -----------------------------------------------------------
create extension if not exists pg_net;
insert into storage.buckets (id, name, public) values
  ('papers', 'papers', false), ('scans', 'scans', false),
  ('crops', 'crops', false), ('exports', 'exports', false)
on conflict (id) do nothing;

-- 2. Migrations --------------------------------------------------------------

-- >>> 0000_scanmark_foundations.sql

-- Shared trigger fn
create or replace function public.set_updated_at() returns trigger language plpgsql set search_path = public as $$
begin new.updated_at = now(); return new; end; $$;

-- PROFILES
create table public.profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  full_name text,
  school_name text,
  default_board text not null default 'AQA' check (default_board in ('AQA','Edexcel','OCR')),
  default_passes text not null default 'thorough' check (default_passes in ('thorough','quick')),
  retention_days int not null default 90 check (retention_days between 1 and 3650),
  allowed_sender_domains text[] not null default '{}',
  is_admin boolean not null default false,
  created_at timestamptz not null default now()
);
grant select, insert, update, delete on public.profiles to authenticated;
grant all on public.profiles to service_role;
alter table public.profiles enable row level security;
create policy "own profile select" on public.profiles for select to authenticated using (id = auth.uid());
create policy "own profile insert" on public.profiles for insert to authenticated with check (id = auth.uid() and is_admin = false);
create policy "own profile update" on public.profiles for update to authenticated using (id = auth.uid()) with check (id = auth.uid());
create policy "own profile delete" on public.profiles for delete to authenticated using (id = auth.uid());

-- Prevent teachers granting themselves admin
create or replace function public.protect_is_admin() returns trigger language plpgsql set search_path = public as $$
begin
  if new.is_admin is distinct from old.is_admin and coalesce(auth.role(),'') <> 'service_role' and current_user not in ('postgres','supabase_admin') then
    new.is_admin := old.is_admin;
  end if;
  return new;
end; $$;
create trigger profiles_protect_admin before update on public.profiles for each row execute function public.protect_is_admin();

create or replace function public.handle_new_user() returns trigger language plpgsql security definer set search_path = public as $$
begin
  insert into public.profiles (id, full_name)
  values (new.id, nullif(coalesce(new.raw_user_meta_data->>'full_name', new.raw_user_meta_data->>'name'), ''))
  on conflict (id) do nothing;
  return new;
end; $$;
create trigger on_auth_user_created after insert on auth.users for each row execute function public.handle_new_user();

-- CLASSES
create table public.classes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  name text not null,
  year_group text,
  rigour text not null default 'standard' check (rigour in ('supportive','standard','exam')),
  created_at timestamptz not null default now()
);

create table public.students (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  first_name text not null,
  last_name text not null,
  candidate_number text,
  created_at timestamptz not null default now()
);

create table public.papers (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  title text not null,
  board text check (board in ('AQA','Edexcel','OCR')),
  tier text check (tier in ('foundation','higher')),
  total_marks int not null default 0,
  stated_total int,
  question_pdf_path text,
  mark_scheme_pdf_path text,
  layout_mode text not null default 'template' check (layout_mode in ('template','whole_page')),
  stamp_corner text not null default 'top_right' check (stamp_corner in ('top_right','top_left','bottom_right')),
  status text not null default 'draft' check (status in ('draft','ready')),
  created_at timestamptz not null default now()
);

create table public.paper_pages (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  paper_id uuid not null references public.papers(id) on delete cascade,
  page_number int not null,
  image_path text,
  width int,
  height int,
  created_at timestamptz not null default now(),
  unique (paper_id, page_number)
);

create table public.questions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  paper_id uuid not null references public.papers(id) on delete cascade,
  number text not null,
  order_index int not null,
  max_marks int not null check (max_marks >= 0),
  type text check (type in ('multiple_choice','short','calculation','extended','graph_diagram')),
  question_text text not null default '',
  mark_scheme text not null default '',
  topic text,
  page_number int,
  created_at timestamptz not null default now(),
  unique (paper_id, number)
);

create table public.question_regions (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  page_number int not null,
  x real not null check (x >= 0 and x <= 1),
  y real not null check (y >= 0 and y <= 1),
  w real not null check (w >= 0 and w <= 1),
  h real not null check (h >= 0 and h <= 1),
  source text check (source in ('ai','teacher')),
  created_at timestamptz not null default now()
);

create table public.scheme_guidance (
  question_id uuid primary key references public.questions(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  concept text not null default '',
  accept text[] not null default '{}',
  reject text[] not null default '{}',
  keywords text[] not null default '{}',
  approved boolean not null default false,
  approved_at timestamptz,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create or replace function public.gen_inbox_code() returns text language plpgsql volatile set search_path = public as $$
declare chars text := 'abcdefghijklmnopqrstuvwxyz0123456789'; result text := ''; i int;
begin
  for i in 1..8 loop
    result := result || substr(chars, 1 + floor(random() * 36)::int, 1);
  end loop;
  return result;
end; $$;

create table public.assessments (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  class_id uuid not null references public.classes(id) on delete cascade,
  paper_id uuid not null references public.papers(id) on delete restrict,
  title text,
  passes text check (passes in ('thorough','quick')),
  inbox_code text not null unique default public.gen_inbox_code() check (inbox_code ~ '^[a-z0-9]{8}$'),
  pilot_mode boolean not null default false,
  status text not null default 'open' check (status in ('open','archived')),
  created_at timestamptz not null default now()
);

create table public.batches (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  source text check (source in ('upload','email')),
  file_paths text[] not null,
  sender_email text,
  status text check (status in ('received','processing','awaiting_confirmation','confirmed','error')),
  page_count int,
  error text,
  created_at timestamptz not null default now()
);

create table public.batch_pages (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  batch_id uuid not null references public.batches(id) on delete cascade,
  page_index int not null,
  image_path text,
  kind text check (kind in ('cover','personalised','answer','blank','unassigned')),
  qr_payload jsonb,
  student_id uuid references public.students(id) on delete set null,
  template_page_number int,
  rotation int not null default 0,
  flags text[] not null default '{}',
  created_at timestamptz not null default now(),
  unique (batch_id, page_index)
);

create table public.scripts (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  student_id uuid references public.students(id),
  status text check (status in ('pending','reading','marking','refereeing','feedback','marked','reviewed','error')),
  total_marks int,
  exam_total int,
  needs_review_count int not null default 0,
  ai_requests int not null default 0,
  error text,
  reviewed_at timestamptz,
  created_at timestamptz not null default now(),
  unique (assessment_id, student_id)
);

create table public.script_pages (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  script_id uuid not null references public.scripts(id) on delete cascade,
  batch_page_id uuid references public.batch_pages(id),
  template_page_number int,
  image_path text,
  created_at timestamptz not null default now()
);

create table public.answer_crops (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  script_id uuid not null references public.scripts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  page_number int,
  region_index int,
  image_path text,
  created_at timestamptz not null default now()
);

create table public.answers (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  script_id uuid not null references public.scripts(id) on delete cascade,
  question_id uuid not null references public.questions(id) on delete cascade,
  transcription text not null default '',
  alt_transcription text not null default '',
  reading_status text not null default 'pending' check (reading_status in ('pending','agree','single','unclear','differ','illegible','teacher')),
  transcription_edited boolean not null default false,
  marks int,
  exam_marks int,
  verdict text check (verdict in ('correct','partial','incorrect','unattempted','unsure')),
  reason text,
  agreement text check (agreement in ('single','unanimous','majority','refereed')),
  review_reasons text[] not null default '{}',
  needs_review boolean not null default false,
  calc_check text not null default 'na' check (calc_check in ('pass','fail','na')),
  teacher_marks int,
  pilot_marks int,
  feedback text not null default '',
  keyword text not null default '',
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now(),
  unique (script_id, question_id)
);

create table public.passes (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  answer_id uuid not null references public.answers(id) on delete cascade,
  pass_type text check (pass_type in ('read','mark','referee')),
  role text,
  model text,
  marks int,
  exam_marks int,
  verdict text,
  transcription text,
  reason text,
  raw jsonb,
  created_at timestamptz not null default now()
);

create table public.script_feedback (
  script_id uuid primary key references public.scripts(id) on delete cascade,
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  www text not null default '',
  ebi text not null default '',
  created_at timestamptz not null default now()
);

create table public.ai_jobs (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  script_id uuid references public.scripts(id) on delete cascade,
  paper_id uuid references public.papers(id) on delete cascade,
  kind text not null check (kind in ('extract_paper','expand_scheme','propose_regions','read_page','mark_script','referee','feedback')),
  payload jsonb not null default '{}',
  status text not null default 'queued' check (status in ('queued','running','done','failed')),
  attempts int not null default 0,
  run_after timestamptz not null default now(),
  locked_at timestamptz,
  result jsonb,
  error text,
  updated_at timestamptz not null default now(),
  created_at timestamptz not null default now()
);

create table public.ai_calls (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  job_id uuid references public.ai_jobs(id) on delete set null,
  kind text,
  role text,
  model text,
  input_tokens int,
  output_tokens int,
  cost_usd numeric,
  latency_ms int,
  ok boolean,
  error text,
  created_at timestamptz not null default now()
);

-- Indexes
create index on public.classes(teacher_id);
create index on public.students(teacher_id); create index on public.students(class_id);
create index on public.papers(teacher_id);
create index on public.paper_pages(teacher_id);
create index on public.questions(teacher_id);
create index on public.question_regions(teacher_id); create index on public.question_regions(question_id);
create index on public.scheme_guidance(teacher_id);
create index on public.assessments(teacher_id); create index on public.assessments(class_id); create index on public.assessments(paper_id);
create index on public.batches(teacher_id); create index on public.batches(assessment_id);
create index on public.batch_pages(teacher_id); create index on public.batch_pages(student_id);
create index on public.scripts(teacher_id); create index on public.scripts(student_id);
create index on public.script_pages(teacher_id); create index on public.script_pages(script_id); create index on public.script_pages(batch_page_id);
create index on public.answer_crops(teacher_id); create index on public.answer_crops(script_id); create index on public.answer_crops(question_id);
create index on public.answers(teacher_id); create index on public.answers(question_id);
create index on public.passes(teacher_id); create index on public.passes(answer_id);
create index on public.script_feedback(teacher_id);
create index on public.ai_jobs(teacher_id); create index on public.ai_jobs(script_id); create index on public.ai_jobs(paper_id);
create index ai_jobs_status_run_after_idx on public.ai_jobs(status, run_after);
create index on public.ai_calls(teacher_id); create index on public.ai_calls(job_id);

-- updated_at triggers
create trigger scheme_guidance_updated before update on public.scheme_guidance for each row execute function public.set_updated_at();
create trigger answers_updated before update on public.answers for each row execute function public.set_updated_at();
create trigger ai_jobs_updated before update on public.ai_jobs for each row execute function public.set_updated_at();

-- Grants + RLS for teacher-owned tables, with parent ownership checks
do $$
declare
  r record;
begin
  for r in select * from (values
    ('classes', 'true'),
    ('students', 'exists (select 1 from public.classes p where p.id = class_id and p.teacher_id = auth.uid())'),
    ('papers', 'true'),
    ('paper_pages', 'exists (select 1 from public.papers p where p.id = paper_id and p.teacher_id = auth.uid())'),
    ('questions', 'exists (select 1 from public.papers p where p.id = paper_id and p.teacher_id = auth.uid())'),
    ('question_regions', 'exists (select 1 from public.questions p where p.id = question_id and p.teacher_id = auth.uid())'),
    ('scheme_guidance', 'exists (select 1 from public.questions p where p.id = question_id and p.teacher_id = auth.uid())'),
    ('assessments', 'exists (select 1 from public.classes p where p.id = class_id and p.teacher_id = auth.uid()) and exists (select 1 from public.papers q where q.id = paper_id and q.teacher_id = auth.uid())'),
    ('batches', 'exists (select 1 from public.assessments p where p.id = assessment_id and p.teacher_id = auth.uid())'),
    ('batch_pages', 'exists (select 1 from public.batches p where p.id = batch_id and p.teacher_id = auth.uid()) and (student_id is null or exists (select 1 from public.students s where s.id = student_id and s.teacher_id = auth.uid()))'),
    ('scripts', 'exists (select 1 from public.assessments p where p.id = assessment_id and p.teacher_id = auth.uid()) and (student_id is null or exists (select 1 from public.students s where s.id = student_id and s.teacher_id = auth.uid()))'),
    ('script_pages', 'exists (select 1 from public.scripts p where p.id = script_id and p.teacher_id = auth.uid()) and (batch_page_id is null or exists (select 1 from public.batch_pages b where b.id = batch_page_id and b.teacher_id = auth.uid()))'),
    ('answer_crops', 'exists (select 1 from public.scripts p where p.id = script_id and p.teacher_id = auth.uid()) and exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = auth.uid())'),
    ('answers', 'exists (select 1 from public.scripts p where p.id = script_id and p.teacher_id = auth.uid()) and exists (select 1 from public.questions q where q.id = question_id and q.teacher_id = auth.uid())'),
    ('passes', 'exists (select 1 from public.answers p where p.id = answer_id and p.teacher_id = auth.uid())'),
    ('script_feedback', 'exists (select 1 from public.scripts p where p.id = script_id and p.teacher_id = auth.uid())')
  ) as t(tbl, parent_check) loop
    execute format('grant select, insert, update, delete on public.%I to authenticated', r.tbl);
    execute format('grant all on public.%I to service_role', r.tbl);
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('create policy "teacher select" on public.%I for select to authenticated using (teacher_id = auth.uid())', r.tbl);
    execute format('create policy "teacher insert" on public.%I for insert to authenticated with check (teacher_id = auth.uid() and %s)', r.tbl, r.parent_check);
    execute format('create policy "teacher update" on public.%I for update to authenticated using (teacher_id = auth.uid()) with check (teacher_id = auth.uid() and %s)', r.tbl, r.parent_check);
    execute format('create policy "teacher delete" on public.%I for delete to authenticated using (teacher_id = auth.uid())', r.tbl);
  end loop;

  foreach r.tbl in array array['ai_jobs','ai_calls'] loop
    execute format('grant select on public.%I to authenticated', r.tbl);
    execute format('grant all on public.%I to service_role', r.tbl);
    execute format('alter table public.%I enable row level security', r.tbl);
    execute format('create policy "teacher select" on public.%I for select to authenticated using (teacher_id = auth.uid())', r.tbl);
  end loop;
end $$;

-- Storage policies
create policy "teacher read own files" on storage.objects for select to authenticated
  using (bucket_id in ('papers','scans','crops','exports') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "teacher upload own files" on storage.objects for insert to authenticated
  with check (bucket_id in ('papers','scans','crops','exports') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "teacher update own files" on storage.objects for update to authenticated
  using (bucket_id in ('papers','scans','crops','exports') and (storage.foldername(name))[1] = auth.uid()::text)
  with check (bucket_id in ('papers','scans','crops','exports') and (storage.foldername(name))[1] = auth.uid()::text);
create policy "teacher delete own files" on storage.objects for delete to authenticated
  using (bucket_id in ('papers','scans','crops','exports') and (storage.foldername(name))[1] = auth.uid()::text);


-- >>> 0001_job_queue.sql

create or replace function public.claim_jobs(p_limit int)
returns setof public.ai_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_jobs set status = 'queued', locked_at = null
  where status = 'running' and locked_at < now() - interval '10 minutes';

  return query
  update public.ai_jobs j
  set status = 'running', locked_at = now(), attempts = j.attempts + 1
  where j.id in (
    select id from public.ai_jobs
    where status = 'queued' and run_after <= now()
    order by created_at
    limit p_limit
    for update skip locked
  )
  returning j.*;
end; $$;
revoke all on function public.claim_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_jobs(int) to service_role;

-- Service-only key/value state (e.g. AI pause flag)
create table public.system_state (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
grant all on public.system_state to service_role;
alter table public.system_state enable row level security;

alter table public.ai_jobs replica identity full;
alter publication supabase_realtime add table public.ai_jobs;


-- >>> 0002_batch_pages_extra_kind.sql
ALTER TABLE public.batch_pages DROP CONSTRAINT IF EXISTS batch_pages_kind_check;
ALTER TABLE public.batch_pages ADD CONSTRAINT batch_pages_kind_check CHECK (kind = ANY (ARRAY['cover','personalised','answer','blank','unassigned','extra']));
CREATE INDEX IF NOT EXISTS batch_pages_batch_idx ON public.batch_pages(batch_id, page_index);
CREATE INDEX IF NOT EXISTS answer_crops_script_idx ON public.answer_crops(script_id);
CREATE INDEX IF NOT EXISTS script_pages_script_idx ON public.script_pages(script_id);

-- >>> 0003_scripts_realtime.sql
ALTER PUBLICATION supabase_realtime ADD TABLE public.scripts;

-- >>> 0004_email_batches.sql
ALTER TABLE public.batches DROP CONSTRAINT batches_status_check;
ALTER TABLE public.batches ADD CONSTRAINT batches_status_check CHECK (status = ANY (ARRAY['received','processing','awaiting_confirmation','confirmed','error','rejected']));
CREATE INDEX IF NOT EXISTS batches_email_append_idx ON public.batches (assessment_id, sender_email, created_at) WHERE source = 'email';
ALTER PUBLICATION supabase_realtime ADD TABLE public.batches;

-- >>> 0005_pilot_reports.sql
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

-- >>> 0006_hardening_retention.sql
-- Archive timestamp for the 30-day-after-archive retention rule
ALTER TABLE public.assessments ADD COLUMN IF NOT EXISTS archived_at timestamptz;
CREATE OR REPLACE FUNCTION public.set_archived_at() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
begin
  if new.status = 'archived' and (old.status is distinct from 'archived') then new.archived_at := now();
  elsif new.status <> 'archived' then new.archived_at := null; end if;
  return new;
end; $$;
CREATE TRIGGER assessments_archived_at BEFORE UPDATE ON public.assessments FOR EACH ROW EXECUTE FUNCTION public.set_archived_at();

-- Thumbnails for lists
ALTER TABLE public.batch_pages ADD COLUMN IF NOT EXISTS thumb_path text;
ALTER TABLE public.script_pages ADD COLUMN IF NOT EXISTS thumb_path text;

-- Deleting a student removes their scripts; deleting a batch keeps scripts but unlinks pages
ALTER TABLE public.scripts DROP CONSTRAINT scripts_student_id_fkey;
ALTER TABLE public.scripts ADD CONSTRAINT scripts_student_id_fkey FOREIGN KEY (student_id) REFERENCES public.students(id) ON DELETE CASCADE;
ALTER TABLE public.script_pages DROP CONSTRAINT script_pages_batch_page_id_fkey;
ALTER TABLE public.script_pages ADD CONSTRAINT script_pages_batch_page_id_fkey FOREIGN KEY (batch_page_id) REFERENCES public.batch_pages(id) ON DELETE SET NULL;

-- Queue of storage objects to remove (filled by delete triggers, drained by the server)
CREATE TABLE public.storage_purge (
  id bigserial PRIMARY KEY,
  bucket text NOT NULL,
  path text NOT NULL,
  created_at timestamptz NOT NULL DEFAULT now()
);
GRANT ALL ON public.storage_purge TO service_role;
GRANT USAGE, SELECT ON SEQUENCE public.storage_purge_id_seq TO service_role;
ALTER TABLE public.storage_purge ENABLE ROW LEVEL SECURITY;

CREATE OR REPLACE FUNCTION public.queue_storage_purge() RETURNS trigger LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
declare p text;
begin
  if tg_table_name = 'batch_pages' then
    insert into storage_purge(bucket, path) select 'scans', x from unnest(array[old.image_path, old.thumb_path]) x where x is not null;
  elsif tg_table_name = 'script_pages' then
    insert into storage_purge(bucket, path) select 'scans', x from unnest(array[old.image_path, old.thumb_path]) x where x is not null;
  elsif tg_table_name = 'answer_crops' then
    if old.image_path is not null then insert into storage_purge(bucket, path) values ('crops', old.image_path); end if;
  elsif tg_table_name = 'batches' then
    foreach p in array coalesce(old.file_paths, '{}') loop insert into storage_purge(bucket, path) values ('scans', p); end loop;
  elsif tg_table_name = 'paper_pages' then
    if old.image_path is not null then insert into storage_purge(bucket, path) values ('papers', old.image_path); end if;
  elsif tg_table_name = 'papers' then
    insert into storage_purge(bucket, path) select 'papers', x from unnest(array[old.question_pdf_path, old.mark_scheme_pdf_path]) x where x is not null;
  end if;
  return old;
end; $$;
REVOKE EXECUTE ON FUNCTION public.queue_storage_purge() FROM PUBLIC, anon, authenticated;
CREATE TRIGGER batch_pages_purge AFTER DELETE ON public.batch_pages FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();
CREATE TRIGGER script_pages_purge AFTER DELETE ON public.script_pages FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();
CREATE TRIGGER answer_crops_purge AFTER DELETE ON public.answer_crops FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();
CREATE TRIGGER batches_purge AFTER DELETE ON public.batches FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();
CREATE TRIGGER paper_pages_purge AFTER DELETE ON public.paper_pages FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();
CREATE TRIGGER papers_purge AFTER DELETE ON public.papers FOR EACH ROW EXECUTE FUNCTION public.queue_storage_purge();

-- >>> 0007_user_roles.sql
create type public.app_role as enum ('admin');
create table public.user_roles (
  id uuid primary key default gen_random_uuid(),
  user_id uuid references auth.users(id) on delete cascade not null,
  role public.app_role not null,
  unique (user_id, role)
);
grant select on public.user_roles to authenticated;
grant all on public.user_roles to service_role;
alter table public.user_roles enable row level security;
create policy "own roles read" on public.user_roles for select to authenticated using (user_id = auth.uid());
create or replace function public.has_role(_user_id uuid, _role public.app_role)
returns boolean language sql stable security definer set search_path = public as $$
  select exists (select 1 from public.user_roles where user_id = _user_id and role = _role)
$$;
grant execute on function public.has_role(uuid, public.app_role) to authenticated, service_role;
insert into public.user_roles (user_id, role) select id, 'admin' from public.profiles where is_admin = true on conflict do nothing;
comment on column public.profiles.is_admin is 'DEPRECATED: replaced by public.user_roles';

-- >>> 0008_grant_named_admins.sql
create or replace function public.grant_named_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null
     and lower(new.email) in ('lrhawden@gmail.com','scirevisionlm@gmail.com') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.grant_named_admins() from public, anon, authenticated;
create trigger on_auth_user_admin_grant
after insert or update of email_confirmed_at on auth.users
for each row execute function public.grant_named_admins();

-- >>> 0009_worker_chain_parked.sql
alter table public.ai_jobs drop constraint if exists ai_jobs_status_check;
alter table public.ai_jobs add constraint ai_jobs_status_check check (status in ('queued','running','done','failed','parked'));
alter table public.scripts drop constraint if exists scripts_status_check;
alter table public.scripts add constraint scripts_status_check check (status in ('pending','reading','marking','refereeing','feedback','marked','reviewed','error','stuck'));

-- Old-style parked jobs (queued, pushed 6h out, no error) become explicit parked rows.
update public.ai_jobs set status = 'parked', error = coalesce(error, 'No handler for job kind ' || kind)
where status = 'queued' and run_after > now() + interval '1 hour';

-- Single-flight worker lease
create or replace function public.try_worker_lease(p_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.system_state(key, value, updated_at)
  values ('worker_lease', jsonb_build_object('until', now() + make_interval(secs => p_seconds)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now()
  where (public.system_state.value->>'until')::timestamptz < now();
  return found;
end; $$;
revoke all on function public.try_worker_lease(int) from public, anon, authenticated;
grant execute on function public.try_worker_lease(int) to service_role;

create or replace function public.release_worker_lease()
returns void language sql security definer set search_path = public as $$
  delete from public.system_state where key = 'worker_lease';
$$;
revoke all on function public.release_worker_lease() from public, anon, authenticated;
grant execute on function public.release_worker_lease() to service_role;

create or replace function public.count_ready_jobs()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.ai_jobs where status = 'queued' and run_after <= now();
$$;
revoke all on function public.count_ready_jobs() from public, anon, authenticated;
grant execute on function public.count_ready_jobs() to service_role;

-- Fire the next worker run from the database so it outlives the current request.
create or replace function public.chain_worker(p_url text, p_secret text, p_depth int)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := p_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || p_secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('depth', p_depth),
    timeout_milliseconds := 5000);
end; $$;
revoke all on function public.chain_worker(text, text, int) from public, anon, authenticated;
grant execute on function public.chain_worker(text, text, int) to service_role;

-- >>> 0010_worker_run_history_token_leases.sql
CREATE TABLE public.worker_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 teacher_id uuid,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 depth integer NOT NULL DEFAULT 0,
 processed integer NOT NULL DEFAULT 0,
 chained boolean NOT NULL DEFAULT false,
 outcome text NOT NULL DEFAULT 'running'
);
GRANT SELECT ON public.worker_runs TO authenticated;
GRANT ALL ON public.worker_runs TO service_role;
ALTER TABLE public.worker_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read worker runs" ON public.worker_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX worker_runs_started_idx ON public.worker_runs(started_at DESC);
ALTER TABLE public.ai_calls ADD COLUMN cost_credits numeric;
ALTER TABLE public.ai_calls ADD COLUMN cost_source text;
COMMENT ON COLUMN public.ai_calls.cost_usd IS 'Only populated from an explicitly USD-denominated gateway response; never convert workspace credits without a verified rate.';
CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_seconds integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE token uuid := gen_random_uuid(); acquired boolean;
BEGIN
 INSERT INTO public.system_state(key,value,updated_at)
 VALUES ('worker_lease',jsonb_build_object('token',token,'until',now()+make_interval(secs=>p_seconds)),now())
 ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()
 WHERE coalesce((public.system_state.value->>'until')::timestamptz,'-infinity'::timestamptz)<now();
 acquired := found;
 RETURN CASE WHEN acquired THEN token ELSE NULL END;
END; $$;
REVOKE ALL ON FUNCTION public.acquire_worker_lease(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.release_worker_lease(p_token uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 DELETE FROM public.system_state WHERE key='worker_lease' AND value->>'token'=p_token::text;
$$;
REVOKE ALL ON FUNCTION public.release_worker_lease(uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.release_worker_lease() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT NULL::void; $$;
COMMENT ON FUNCTION public.try_worker_lease(integer) IS 'DEPRECATED: replaced by acquire_worker_lease(integer), which returns an ownership token.';
COMMENT ON FUNCTION public.release_worker_lease() IS 'DEPRECATED: no-op; token required to avoid releasing another run''s lease.';
CREATE OR REPLACE FUNCTION public.claim_jobs(p_limit integer) RETURNS SETOF public.ai_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE public.ai_jobs SET status='queued',locked_at=NULL WHERE status='running' AND locked_at < now()-interval '4 minutes';
 RETURN QUERY UPDATE public.ai_jobs j SET status='running',locked_at=now(),attempts=j.attempts+1
 WHERE j.id IN (SELECT id FROM public.ai_jobs WHERE status='queued' AND run_after<=now() ORDER BY created_at LIMIT p_limit FOR UPDATE SKIP LOCKED) RETURNING j.*;
END; $$;
REVOKE ALL ON FUNCTION public.claim_jobs(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_jobs(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.chain_worker(p_url text,p_secret text,p_depth integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
BEGIN
 PERFORM net.http_post(url:=p_url,headers:=jsonb_build_object('Authorization','Bearer '||p_secret,'Content-Type','application/json'),body:=jsonb_build_object('depth',p_depth),timeout_milliseconds:=150000);
END; $$;
REVOKE ALL ON FUNCTION public.chain_worker(text,text,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chain_worker(text,text,integer) TO service_role;

-- >>> 0011_disable_legacy_worker_lease_acquisition.sql
CREATE OR REPLACE FUNCTION public.try_worker_lease(p_seconds integer) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT false; $$;
COMMENT ON FUNCTION public.try_worker_lease(integer) IS 'DEPRECATED: disabled so older deployments cannot acquire tokenless leases; use acquire_worker_lease(integer).';
REVOKE ALL ON FUNCTION public.try_worker_lease(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.try_worker_lease(integer) TO service_role;

-- >>> 0012_cancel_mark_scheme_expansion.sql
ALTER TABLE public.ai_jobs DROP CONSTRAINT ai_jobs_status_check;
ALTER TABLE public.ai_jobs ADD CONSTRAINT ai_jobs_status_check CHECK (status IN ('queued','running','done','failed','parked','cancelled'));

-- Cancellation is terminal even if an older worker later writes a completion/error.
CREATE FUNCTION public.keep_expansion_cancelled() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.kind = 'expand_scheme' AND OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN RETURN NULL; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER keep_expansion_cancelled BEFORE UPDATE ON public.ai_jobs FOR EACH ROW EXECUTE FUNCTION public.keep_expansion_cancelled();

-- Lock the same job row used by cancellation, so saving and stopping cannot race.
CREATE FUNCTION public.save_expanded_scheme(p_job_id uuid, p_rows jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.ai_jobs; r jsonb;
BEGIN
  SELECT * INTO j FROM public.ai_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR j.kind <> 'expand_scheme' OR j.status <> 'running' THEN RETURN false; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN RAISE EXCEPTION 'Invalid guidance'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.questions WHERE id = (r->>'question_id')::uuid AND paper_id = j.paper_id AND teacher_id = j.teacher_id) THEN RAISE EXCEPTION 'Question not in paper'; END IF;
    INSERT INTO public.scheme_guidance(question_id, teacher_id, concept, accept, reject, keywords, approved, approved_at)
    VALUES ((r->>'question_id')::uuid, j.teacher_id, r->>'concept', ARRAY(SELECT jsonb_array_elements_text(r->'accept')), ARRAY(SELECT jsonb_array_elements_text(r->'reject')), ARRAY(SELECT jsonb_array_elements_text(r->'keywords')), false, NULL)
    ON CONFLICT (question_id) DO UPDATE SET concept = excluded.concept, accept = excluded.accept, reject = excluded.reject, keywords = excluded.keywords, approved = false, approved_at = NULL;
  END LOOP;
  UPDATE public.ai_jobs SET status = 'done', result = jsonb_build_object('questions', jsonb_array_length(p_rows)), error = NULL, locked_at = NULL WHERE id = j.id;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.save_expanded_scheme(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_expanded_scheme(uuid,jsonb) TO service_role;

-- >>> 0013_reading_worker_pool_and_deadline_history.sql
ALTER TABLE public.worker_runs ADD COLUMN caller_timeout_ms integer;
ALTER TABLE public.worker_runs ADD COLUMN finished_before_caller_timeout boolean;
COMMENT ON COLUMN public.worker_runs.caller_timeout_ms IS 'pg_net caller timeout for this worker request, in milliseconds.';
COMMENT ON COLUMN public.worker_runs.finished_before_caller_timeout IS 'True when the worker recorded completion before the pg_net caller timeout; null for an interrupted run.';
CREATE OR REPLACE FUNCTION public.chain_worker(p_url text,p_secret text,p_depth integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
BEGIN
 PERFORM net.http_post(url:=p_url,headers:=jsonb_build_object('Authorization','Bearer '||p_secret,'Content-Type','application/json'),body:=jsonb_build_object('depth',p_depth),timeout_milliseconds:=280000);
END; $$;
REVOKE ALL ON FUNCTION public.chain_worker(text,text,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chain_worker(text,text,integer) TO service_role;

-- >>> 0014_private_preview_admin_only_access.sql
create or replace function public.private_preview_admin_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null or lower(new.email) not in ('lrhawden@gmail.com', 'scirevisionlm@gmail.com') then
    raise exception 'ScanMark is currently limited to the two administrator accounts';
  end if;
  return new;
end;
$$;
revoke execute on function public.private_preview_admin_signup() from public, anon, authenticated;
create trigger on_auth_user_private_preview
before insert on auth.users
for each row execute function public.private_preview_admin_signup();

do $$
declare
  r record;
begin
  for r in select distinct tablename from pg_policies where schemaname = 'public' loop
    execute format(
      'create policy "Private preview admins only" on public.%I as restrictive for all to authenticated using (public.has_role(auth.uid(), ''admin'')) with check (public.has_role(auth.uid(), ''admin''))',
      r.tablename
    );
  end loop;
end;
$$;

create policy "Private preview admins only"
on storage.objects
as restrictive
for all
to authenticated
using (
  bucket_id in ('papers', 'scans', 'crops', 'exports')
  and public.has_role(auth.uid(), 'admin')
)
with check (
  bucket_id in ('papers', 'scans', 'crops', 'exports')
  and public.has_role(auth.uid(), 'admin')
);

-- >>> 0015_robust_scan_intake_not_found.sql
ALTER TABLE public.answer_crops ADD COLUMN flags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.answers ADD COLUMN reading_flags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.answers DROP CONSTRAINT answers_reading_status_check;
ALTER TABLE public.answers ADD CONSTRAINT answers_reading_status_check CHECK (reading_status IN ('pending','agree','single','unclear','differ','illegible','not_found','teacher'));

-- >>> 0016_cost_reduction_checkpoints_cache_metrics.sql
ALTER TABLE public.ai_calls ADD COLUMN cache_read_tokens integer;
ALTER TABLE public.ai_calls ADD COLUMN cache_write_tokens integer;
ALTER TABLE public.passes ADD COLUMN job_id uuid REFERENCES public.ai_jobs(id) ON DELETE CASCADE;
CREATE INDEX passes_job_id_idx ON public.passes(job_id);
ALTER TABLE public.answers DROP CONSTRAINT answers_reading_status_check;
ALTER TABLE public.answers ADD CONSTRAINT answers_reading_status_check CHECK (reading_status IN ('pending','agree','single','unclear','differ','illegible','not_found','teacher','blank_auto'));

-- >>> 0017_cost_profiles_marking_modes_budgets.sql
ALTER TABLE public.profiles
  ADD COLUMN default_model_profile text NOT NULL DEFAULT 'economy',
  ADD COLUMN monthly_credit_limit numeric;
ALTER TABLE public.assessments
  ADD COLUMN model_profile text NOT NULL DEFAULT 'economy';
ALTER TABLE public.scripts
  ADD COLUMN model_profile text,
  ADD COLUMN marking_mode text;

ALTER TABLE public.profiles DROP CONSTRAINT profiles_default_passes_check;
ALTER TABLE public.assessments DROP CONSTRAINT assessments_passes_check;

UPDATE public.assessments SET model_profile = 'premium';
UPDATE public.scripts s
SET model_profile = a.model_profile, marking_mode = a.passes
FROM public.assessments a
WHERE a.id = s.assessment_id;
UPDATE public.profiles SET default_passes = 'standard';

ALTER TABLE public.scripts
  ALTER COLUMN model_profile SET DEFAULT 'economy',
  ALTER COLUMN model_profile SET NOT NULL,
  ALTER COLUMN marking_mode SET DEFAULT 'standard',
  ALTER COLUMN marking_mode SET NOT NULL;

ALTER TABLE public.profiles
  ADD CONSTRAINT profiles_default_passes_check CHECK (default_passes IN ('standard', 'thorough', 'quick')),
  ADD CONSTRAINT profiles_default_model_profile_check CHECK (default_model_profile IN ('economy', 'premium')),
  ADD CONSTRAINT profiles_monthly_credit_limit_check CHECK (monthly_credit_limit IS NULL OR monthly_credit_limit > 0);
ALTER TABLE public.assessments
  ADD CONSTRAINT assessments_passes_check CHECK (passes IN ('standard', 'thorough', 'quick')),
  ADD CONSTRAINT assessments_model_profile_check CHECK (model_profile IN ('economy', 'premium'));
ALTER TABLE public.scripts
  ADD CONSTRAINT scripts_model_profile_check CHECK (model_profile IN ('economy', 'premium')),
  ADD CONSTRAINT scripts_marking_mode_check CHECK (marking_mode IN ('standard', 'thorough', 'quick'));

-- >>> 0018_script_run_attribution_and_budget_usage.sql
ALTER TABLE public.scripts ADD COLUMN run_started_at timestamp with time zone;
UPDATE public.scripts SET run_started_at = created_at;
ALTER TABLE public.scripts ALTER COLUMN run_started_at SET DEFAULT now(), ALTER COLUMN run_started_at SET NOT NULL;

CREATE OR REPLACE FUNCTION public.teacher_month_credits(p_teacher uuid, p_month timestamp with time zone)
RETURNS numeric
LANGUAGE sql STABLE SECURITY DEFINER SET search_path = public
AS $$
  SELECT coalesce(sum(cost_credits), 0)::numeric
  FROM public.ai_calls
  WHERE teacher_id = p_teacher AND created_at >= date_trunc('month', p_month);
$$;
REVOKE ALL ON FUNCTION public.teacher_month_credits(uuid, timestamp with time zone) FROM PUBLIC;
GRANT EXECUTE ON FUNCTION public.teacher_month_credits(uuid, timestamp with time zone) TO service_role;

-- >>> 0020_feedback_tailoring.sql

-- Teacher-tailored feedback.
-- Each assessment chooses which parts of feedback students get, how many questions get feedback,
-- and in what order of priority. Each question can hold a breakdown written once per paper
-- (how to answer it, a model answer, the common mistake, a practice question), which the teacher can edit.
-- Run once in the Supabase SQL editor.

alter table public.assessments
  add column if not exists feedback_parts text[] not null default array['missed','keyword','model_answer','practice']::text[],
  add column if not exists feedback_limit int default 5,
  add column if not exists feedback_priority text not null default 'long_first';

alter table public.assessments drop constraint if exists assessments_feedback_parts_check;
alter table public.assessments add constraint assessments_feedback_parts_check
  check (feedback_parts <@ array['missed','keyword','steps','model_answer','mistake','practice']::text[]);
alter table public.assessments drop constraint if exists assessments_feedback_limit_check;
alter table public.assessments add constraint assessments_feedback_limit_check
  check (feedback_limit is null or feedback_limit between 1 and 50);
alter table public.assessments drop constraint if exists assessments_feedback_priority_check;
alter table public.assessments add constraint assessments_feedback_priority_check
  check (feedback_priority in ('long_first','most_lost','paper_order'));

-- {"steps": [], "model_answer": "", "mistake": "", "practice_question": "", "practice_answer": "", "edited": false}
alter table public.questions add column if not exists breakdown jsonb;

-- Whether this answer is one of the questions the student gets feedback on (within the limit).
alter table public.answers add column if not exists feedback_selected boolean not null default false;

-- Allowed job kinds: the app's own, plus any kind already in the table (older jobs on a live
-- project may carry kinds this repository does not know; they are kept, never rejected).
do $$
declare kinds text[];
begin
  select array(select distinct k from unnest(array['extract_paper', 'expand_scheme', 'propose_regions', 'read_page', 'mark_script', 'referee', 'feedback', 'write_breakdown']::text[] || coalesce((select array_agg(distinct kind) from public.ai_jobs), '{}')) as k where k is not null order by k) into kinds;
  alter table public.ai_jobs drop constraint if exists ai_jobs_kind_check;
  execute format('alter table public.ai_jobs add constraint ai_jobs_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

-- >>> 0021_teacher_marked_scripts.sql

-- Scripts the teacher has already marked on paper, usually in red pen.
-- The teacher's marks are read off the scans and count ahead of the AI's; the AI still reads and
-- marks each answer so feedback and analysis can be written. Each teacher has a marking style: a
-- description in their own words, plus examples saved whenever they correct a mark read off a page.
-- Run once in the Supabase SQL editor, after 0020.

alter table public.assessments add column if not exists marked_by_teacher boolean not null default false;

alter table public.profiles add column if not exists marking_style text not null default '';

-- read: the mark was read off the page and is in teacher_marks.
-- unsure: a mark was seen but could not be read with confidence; teacher_marks stays empty until the teacher sets it.
-- not_marked: no teacher mark was found for this question.
-- null: not a teacher-marked script.
alter table public.answers
  add column if not exists teacher_marks_status text,
  add column if not exists teacher_marks_read int,
  add column if not exists teacher_marks_seen text not null default '';
alter table public.answers drop constraint if exists answers_teacher_marks_status_check;
alter table public.answers add constraint answers_teacher_marks_status_check
  check (teacher_marks_status is null or teacher_marks_status in ('read','unsure','not_marked'));

create table if not exists public.teacher_marking_examples (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null default auth.uid() references public.profiles(id) on delete cascade,
  answer_id uuid references public.answers(id) on delete set null,
  seen text not null,
  read_marks int,
  correct_marks int not null,
  max_marks int not null,
  created_at timestamptz not null default now()
);
grant select, delete on public.teacher_marking_examples to authenticated;
grant all on public.teacher_marking_examples to service_role;
alter table public.teacher_marking_examples enable row level security;
drop policy if exists "own marking examples read" on public.teacher_marking_examples;
create policy "own marking examples read" on public.teacher_marking_examples for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "own marking examples delete" on public.teacher_marking_examples;
create policy "own marking examples delete" on public.teacher_marking_examples for delete to authenticated using (teacher_id = auth.uid());
-- Same private-preview rule as every other table (0014).
drop policy if exists "Private preview admins only" on public.teacher_marking_examples;
create policy "Private preview admins only" on public.teacher_marking_examples as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));
create index if not exists teacher_marking_examples_teacher_idx on public.teacher_marking_examples (teacher_id, created_at desc);

-- When a teacher corrects a mark that was read off their page (or settles one that was unsure),
-- keep it as an example of how they mark. Only the description of the marks is kept, never the student's words.
create or replace function public.save_marking_example() returns trigger
language plpgsql security definer set search_path = public as $$
declare max_m int;
begin
  -- Only a signed-in teacher's change counts; the marking jobs write as the service role.
  if auth.uid() is null then return new; end if;
  if old.teacher_marks_status is null or new.teacher_marks is null or coalesce(new.teacher_marks_seen, '') = '' then return new; end if;
  if new.teacher_marks is not distinct from old.teacher_marks then return new; end if;
  if new.teacher_marks is not distinct from new.teacher_marks_read and old.teacher_marks_status = 'read' then return new; end if;
  select q.max_marks into max_m from public.questions q where q.id = new.question_id;
  delete from public.teacher_marking_examples where answer_id = new.id;
  insert into public.teacher_marking_examples (teacher_id, answer_id, seen, read_marks, correct_marks, max_marks)
    values (new.teacher_id, new.id, new.teacher_marks_seen, new.teacher_marks_read, new.teacher_marks, coalesce(max_m, new.teacher_marks));
  return new;
end $$;
revoke execute on function public.save_marking_example() from public, anon, authenticated;
drop trigger if exists answers_save_marking_example on public.answers;
create trigger answers_save_marking_example after update of teacher_marks on public.answers
  for each row execute function public.save_marking_example();

-- >>> 0022_reading_ages.sql

-- Reading ages, so feedback is written in language each student can read.
-- A class can carry one reading age for everyone; a student's own reading age, if set, wins.
-- Stored in years, e.g. 9.5 for "9 years 6 months". Empty means write as before (GCSE level).
-- Run once in the Supabase SQL editor, after 0021.

alter table public.classes add column if not exists reading_age numeric(4,2);
alter table public.classes drop constraint if exists classes_reading_age_check;
alter table public.classes add constraint classes_reading_age_check check (reading_age is null or reading_age between 5 and 18);

alter table public.students add column if not exists reading_age numeric(4,2);
alter table public.students drop constraint if exists students_reading_age_check;
alter table public.students add constraint students_reading_age_check check (reading_age is null or reading_age between 5 and 18);

-- >>> 0023_examiner_reports.sql

-- Class examiner reports: once a class set is marked, a short report on how the class did on each
-- question, in the style of an exam board's examiner report, to help the teacher plan teaching.
-- Written by the examiner_report job; one report per assessment, replaced when rewritten.
-- Run once in the Supabase SQL editor, after 0022.

-- Allowed job kinds: the app's own, plus any kind already in the table (older jobs on a live
-- project may carry kinds this repository does not know; they are kept, never rejected).
do $$
declare kinds text[];
begin
  select array(select distinct k from unnest(array['extract_paper', 'expand_scheme', 'propose_regions', 'read_page', 'mark_script', 'referee', 'feedback', 'write_breakdown', 'examiner_report']::text[] || coalesce((select array_agg(distinct kind) from public.ai_jobs), '{}')) as k where k is not null order by k) into kinds;
  alter table public.ai_jobs drop constraint if exists ai_jobs_kind_check;
  execute format('alter table public.ai_jobs add constraint ai_jobs_kind_check check (kind = any (%L::text[]))', kinds);
end $$;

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

-- >>> 0024_read_names_with_ai.sql

-- Opt-in AI name reading for sorting scans that carry no RedPen QR code.
-- Off by default. When a teacher turns it on, only the top strip of a paper's front page (where the
-- name is written) is sent to the AI to read the name; the class list is never sent, matching
-- happens in the app, the image is not stored, and the teacher confirms every match.
-- Run once in the Supabase SQL editor, after 0023.
alter table public.profiles add column if not exists read_names_with_ai boolean not null default false;

-- >>> 0025_feedback_levels.sql

-- Feedback in line with the EEF guidance on teacher feedback (mark-script.server.ts feedback()).
-- feedback_level: what kind of error the feedback is about, for answers chosen for feedback:
--   task (one piece of knowledge), process (method: equation, unit, a step) or exam_technique
--   (the command word was not met). It is not printed; it shapes the Even better if points and the
--   class examiner report's exam technique counts.
-- retry / retry_answer: one new question testing this student's own error, and its answer for the teacher.
-- feedback_parts may now hold 'hint': near misses get a pointer to the error instead of the answer.
-- Run once in the Supabase SQL editor, after 0024.
alter table public.answers
  add column if not exists feedback_level text,
  add column if not exists retry text not null default '',
  add column if not exists retry_answer text not null default '';
alter table public.answers drop constraint if exists answers_feedback_level_check;
alter table public.answers add constraint answers_feedback_level_check
  check (feedback_level is null or feedback_level in ('task','process','exam_technique'));
alter table public.assessments drop constraint if exists assessments_feedback_parts_check;
alter table public.assessments add constraint assessments_feedback_parts_check
  check (feedback_parts <@ array['missed','keyword','steps','model_answer','mistake','practice','hint']::text[]);

-- >>> 0026_sign_ins_and_account_spend.sql

-- Who signs in, and what each account spends on AI.
-- Run once in the Supabase SQL editor, after 0025.
--
-- sign_ins: one row each time someone signs in. Supabase Auth creates a row in auth.sessions
-- for every sign-in (refreshing a token does not), so a trigger there copies the user and time.
-- The trigger can never stop a sign-in: any error in it is swallowed.
-- Only the service role (the admin page) reads it; no IP address or browser details are kept.

create table if not exists public.sign_ins (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  signed_in_at timestamptz not null default now()
);
create index if not exists sign_ins_user_time on public.sign_ins(user_id, signed_in_at desc);
alter table public.sign_ins enable row level security;
revoke all on public.sign_ins from anon, authenticated;
grant all on public.sign_ins to service_role;

create or replace function public.record_sign_in() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.sign_ins (user_id, signed_in_at) values (new.user_id, coalesce(new.created_at, now()));
  exception when others then
    null; -- recording a sign-in must never block one
  end;
  return new;
end $$;

drop trigger if exists on_auth_session_created on auth.sessions;
create trigger on_auth_session_created after insert on auth.sessions
for each row execute function public.record_sign_in();

-- Sessions still open when this runs are the only earlier sign-ins Supabase keeps.
insert into public.sign_ins (user_id, signed_in_at)
select s.user_id, s.created_at from auth.sessions s
where s.created_at is not null
  and not exists (select 1 from public.sign_ins i where i.user_id = s.user_id and i.signed_in_at = s.created_at);

-- One row per account for the admin page: sign-ins and estimated AI spend (US$, Anthropic list prices).
-- Summed in the database, so it is not limited by how many ai_calls rows a request can fetch.
create or replace function public.admin_account_activity()
returns table (
  user_id uuid, email text, full_name text, school_name text,
  joined_at timestamptz, last_sign_in_at timestamptz,
  sign_ins_30d bigint, sign_ins_total bigint,
  spend_this_month numeric, spend_last_month numeric, spend_total numeric, ai_calls_total bigint
)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, p.full_name, p.school_name, u.created_at,
    greatest(u.last_sign_in_at, (select max(signed_in_at) from public.sign_ins i where i.user_id = u.id)),
    (select count(*) from public.sign_ins i where i.user_id = u.id and i.signed_in_at >= now() - interval '30 days'),
    (select count(*) from public.sign_ins i where i.user_id = u.id),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id and c.created_at >= date_trunc('month', now())), 0),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id and c.created_at >= date_trunc('month', now()) - interval '1 month' and c.created_at < date_trunc('month', now())), 0),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id), 0),
    (select count(*) from public.ai_calls c where c.teacher_id = u.id)
  from auth.users u left join public.profiles p on p.id = u.id
  order by 11 desc, 6 desc nulls last;
$$;
revoke all on function public.admin_account_activity() from public, anon, authenticated;
grant execute on function public.admin_account_activity() to service_role;

-- Spend per account per month, for the CSV download.
create or replace function public.admin_monthly_spend()
returns table (user_id uuid, month date, ai_calls bigint, spend_usd numeric)
language sql stable security definer set search_path = public as $$
  select c.teacher_id, date_trunc('month', c.created_at)::date, count(*), coalesce(sum(c.cost_usd), 0)
  from public.ai_calls c group by 1, 2 order by 2 desc, 4 desc;
$$;
revoke all on function public.admin_monthly_spend() from public, anon, authenticated;
grant execute on function public.admin_monthly_spend() to service_role;

-- >>> 0027_grade_boundaries.sql

-- Grade boundaries for a paper, so every total can be shown with a grade.
-- Set by the teacher or head of department on the paper's Grades tab (or from an assessment's Analysis tab)
-- and changed whenever they like, before or after marking: grades are never stored, they are worked out from
-- these boundaries wherever a total is shown (src/lib/grades.ts), so a change shows everywhere at once.
-- Shape: {"basis": "percent" | "marks", "grades": [{"label": "9", "min": 80}, ...], "below": "U"}.
-- Labels are free text (9 to 1, A* to U, 5+ 5= 5-, Secure ...). Empty means no grades are shown.
-- Covered by the papers table's existing row-level security. Run once in the Supabase SQL editor, after 0026.

alter table public.papers add column if not exists grade_boundaries jsonb;
alter table public.papers drop constraint if exists papers_grade_boundaries_check;
alter table public.papers add constraint papers_grade_boundaries_check
  check (grade_boundaries is null or (jsonb_typeof(grade_boundaries) = 'object' and jsonb_typeof(grade_boundaries -> 'grades') = 'array'));

-- >>> 0028_typed_answers.sql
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

-- >>> 0029_paper_level.sql
-- A paper's level: its key stage and a reading age, beside the tier it already has (0000).
-- Everything written for students from the paper uses them (src/lib/paper-level.ts): the question
-- breakdowns with their extension questions, and each student's feedback, where a student's or a
-- class's own reading age still wins over the paper's.
-- key_stage: 'ks3', 'ks4' (GCSE) or 'ks5' (A level); empty is treated as GCSE, as every paper was.
-- reading_age: years, 5 to 18 (9.5 is 9 years 6 months), as classes.reading_age (0022); empty means none.
-- Covered by the papers table's existing row-level security. Run once in the Supabase SQL editor, after 0028.

alter table public.papers add column if not exists key_stage text;
alter table public.papers add column if not exists reading_age numeric(4,2);
alter table public.papers drop constraint if exists papers_key_stage_check;
alter table public.papers add constraint papers_key_stage_check check (key_stage is null or key_stage in ('ks3', 'ks4', 'ks5'));
alter table public.papers drop constraint if exists papers_reading_age_check;
alter table public.papers add constraint papers_reading_age_check check (reading_age is null or (reading_age >= 5 and reading_age <= 18));

-- >>> 0030_billing.sql
-- Pay per batch (owner's pricing, December 2026): 2p a page uploaded, £2 at least per payment, a one-off £3
-- the first time a paper is paid for, a few free re-marks per assessment, then re-marks by the page.
-- Payment is by Stripe Checkout; nothing here holds card details.
--
-- billing_orders: one row per Checkout payment. Written only by the server (service role): a teacher can read
-- their own rows but never create or change one, so a row marked paid always came from Stripe.
-- billing_usage: what each confirmed paper or re-mark used of what was paid for its assessment.
-- scripts.billed_at: set the first time a student's paper is paid for, so reading it again counts as a re-mark.
-- billing_job_spend: what an assessment has spent on AI against what was paid for it, for the spend cap.
-- Billing only switches on when STRIPE_SECRET_KEY is set in Netlify; until then this changes nothing.
-- Run once in the Supabase SQL editor, after 0029.

create table if not exists public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid references public.assessments(id) on delete set null,
  paper_id uuid references public.papers(id) on delete set null,
  pages int not null check (pages >= 0),
  setup_fee_pence int not null default 0 check (setup_fee_pence >= 0),
  amount_pence int not null check (amount_pence >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired')),
  stripe_session_id text unique,
  stripe_payment_intent text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists billing_orders_assessment on public.billing_orders(assessment_id, status);
create index if not exists billing_orders_teacher on public.billing_orders(teacher_id, created_at desc);
alter table public.billing_orders enable row level security;
revoke all on public.billing_orders from anon, authenticated;
grant select on public.billing_orders to authenticated;
grant all on public.billing_orders to service_role;
drop policy if exists "own billing orders" on public.billing_orders;
create policy "own billing orders" on public.billing_orders for select to authenticated using (teacher_id = auth.uid());
-- Same private-preview rule as every other table (0014).
drop policy if exists "Private preview admins only" on public.billing_orders;
create policy "Private preview admins only" on public.billing_orders as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table if not exists public.billing_usage (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  script_id uuid references public.scripts(id) on delete set null,
  kind text not null check (kind in ('mark', 'remark_free', 'remark_paid')),
  pages int not null check (pages >= 0),
  created_at timestamptz not null default now()
);
create index if not exists billing_usage_assessment on public.billing_usage(assessment_id);
alter table public.billing_usage enable row level security;
revoke all on public.billing_usage from anon, authenticated;
grant select on public.billing_usage to authenticated;
grant all on public.billing_usage to service_role;
drop policy if exists "own billing usage" on public.billing_usage;
create policy "own billing usage" on public.billing_usage for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "Private preview admins only" on public.billing_usage;
create policy "Private preview admins only" on public.billing_usage as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

alter table public.scripts add column if not exists billed_at timestamptz;

-- A teacher may not mark their own paper as paid for: billed_at is the server's to set.
create or replace function public.protect_billed_at() returns trigger language plpgsql set search_path = public as $$
begin
  if new.billed_at is distinct from old.billed_at and coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    new.billed_at := old.billed_at;
  end if;
  return new;
end $$;
drop trigger if exists protect_billed_at on public.scripts;
create trigger protect_billed_at before update on public.scripts for each row execute function public.protect_billed_at();

-- AI spend (US$, list prices) of the assessment a job belongs to, and what has been paid for that assessment.
create or replace function public.billing_job_spend(p_job uuid)
returns table (assessment_id uuid, spent_usd numeric, paid_pence bigint)
language sql stable security definer set search_path = public as $$
  select s.assessment_id,
    coalesce((select sum(c.cost_usd) from public.ai_calls c join public.ai_jobs j2 on j2.id = c.job_id
              join public.scripts s2 on s2.id = j2.script_id where s2.assessment_id = s.assessment_id), 0),
    coalesce((select sum(o.amount_pence - o.setup_fee_pence) from public.billing_orders o
              where o.assessment_id = s.assessment_id and o.status = 'paid'), 0)
  from public.ai_jobs j join public.scripts s on s.id = j.script_id
  where j.id = p_job;
$$;
revoke all on function public.billing_job_spend(uuid) from public, anon, authenticated;
grant execute on function public.billing_job_spend(uuid) to service_role;

-- 3. This project's administrators -------------------------------------------
-- Migrations 0008 and 0014 hard-code the original project's two admin emails:
-- only those can sign up, and they become admins on confirming their email.
-- Replace both lists with this project's own.
create or replace function public.grant_named_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null
     and lower(new.email) in ('scirevisionlm@gmail.com', 'lrhawden@gmail.com') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;

create or replace function public.private_preview_admin_signup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or lower(new.email) not in ('scirevisionlm@gmail.com', 'lrhawden@gmail.com') then
    raise exception 'ScanMark is currently limited to its administrator accounts';
  end if;
  return new;
end;
$$;

commit;
