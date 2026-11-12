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
