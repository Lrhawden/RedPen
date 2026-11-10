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