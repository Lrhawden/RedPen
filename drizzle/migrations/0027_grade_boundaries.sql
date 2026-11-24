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
