ALTER TABLE public.batch_pages DROP CONSTRAINT IF EXISTS batch_pages_kind_check;
ALTER TABLE public.batch_pages ADD CONSTRAINT batch_pages_kind_check CHECK (kind = ANY (ARRAY['cover','personalised','answer','blank','unassigned','extra']));
CREATE INDEX IF NOT EXISTS batch_pages_batch_idx ON public.batch_pages(batch_id, page_index);
CREATE INDEX IF NOT EXISTS answer_crops_script_idx ON public.answer_crops(script_id);
CREATE INDEX IF NOT EXISTS script_pages_script_idx ON public.script_pages(script_id);