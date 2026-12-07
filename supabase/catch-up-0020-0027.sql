-- Catch-up for a database set up from an older setup.sql (migrations 0000-0018 only).
-- Paste the whole file into the Supabase SQL Editor and run it once. It runs as one
-- transaction: if anything fails, nothing is changed.
begin;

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

-- Opt-in AI name reading for sorting scans that carry no Test-Marking QR code.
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

commit;
