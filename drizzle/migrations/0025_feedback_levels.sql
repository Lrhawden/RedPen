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
