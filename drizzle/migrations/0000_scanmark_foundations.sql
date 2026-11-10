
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
