ALTER TABLE public.answer_crops ADD COLUMN flags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.answers ADD COLUMN reading_flags text[] NOT NULL DEFAULT '{}';
ALTER TABLE public.answers DROP CONSTRAINT answers_reading_status_check;
ALTER TABLE public.answers ADD CONSTRAINT answers_reading_status_check CHECK (reading_status IN ('pending','agree','single','unclear','differ','illegible','not_found','teacher'));