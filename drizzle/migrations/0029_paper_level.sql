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
