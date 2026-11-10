ALTER TABLE public.ai_calls ADD COLUMN cache_read_tokens integer;
ALTER TABLE public.ai_calls ADD COLUMN cache_write_tokens integer;
ALTER TABLE public.passes ADD COLUMN job_id uuid REFERENCES public.ai_jobs(id) ON DELETE CASCADE;
CREATE INDEX passes_job_id_idx ON public.passes(job_id);
ALTER TABLE public.answers DROP CONSTRAINT answers_reading_status_check;
ALTER TABLE public.answers ADD CONSTRAINT answers_reading_status_check CHECK (reading_status IN ('pending','agree','single','unclear','differ','illegible','not_found','teacher','blank_auto'));