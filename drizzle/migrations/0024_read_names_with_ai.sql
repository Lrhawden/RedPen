-- Opt-in AI name reading for sorting scans that carry no Test-Marking QR code.
-- Off by default. When a teacher turns it on, only the top strip of a paper's front page (where the
-- name is written) is sent to the AI to read the name; the class list is never sent, matching
-- happens in the app, the image is not stored, and the teacher confirms every match.
-- Run once in the Supabase SQL editor, after 0023.
alter table public.profiles add column if not exists read_names_with_ai boolean not null default false;
