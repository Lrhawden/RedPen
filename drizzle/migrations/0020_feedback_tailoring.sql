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
