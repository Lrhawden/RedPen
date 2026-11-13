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
