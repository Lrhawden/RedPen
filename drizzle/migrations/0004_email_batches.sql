ALTER TABLE public.batches DROP CONSTRAINT batches_status_check;
ALTER TABLE public.batches ADD CONSTRAINT batches_status_check CHECK (status = ANY (ARRAY['received','processing','awaiting_confirmation','confirmed','error','rejected']));
CREATE INDEX IF NOT EXISTS batches_email_append_idx ON public.batches (assessment_id, sender_email, created_at) WHERE source = 'email';
ALTER PUBLICATION supabase_realtime ADD TABLE public.batches;