ALTER TABLE public.ai_jobs DROP CONSTRAINT ai_jobs_status_check;
ALTER TABLE public.ai_jobs ADD CONSTRAINT ai_jobs_status_check CHECK (status IN ('queued','running','done','failed','parked','cancelled'));

-- Cancellation is terminal even if an older worker later writes a completion/error.
CREATE FUNCTION public.keep_expansion_cancelled() RETURNS trigger LANGUAGE plpgsql SET search_path = public AS $$
BEGIN
  IF OLD.kind = 'expand_scheme' AND OLD.status = 'cancelled' AND NEW.status <> 'cancelled' THEN RETURN NULL; END IF;
  RETURN NEW;
END; $$;
CREATE TRIGGER keep_expansion_cancelled BEFORE UPDATE ON public.ai_jobs FOR EACH ROW EXECUTE FUNCTION public.keep_expansion_cancelled();

-- Lock the same job row used by cancellation, so saving and stopping cannot race.
CREATE FUNCTION public.save_expanded_scheme(p_job_id uuid, p_rows jsonb) RETURNS boolean LANGUAGE plpgsql SECURITY DEFINER SET search_path = public AS $$
DECLARE j public.ai_jobs; r jsonb;
BEGIN
  SELECT * INTO j FROM public.ai_jobs WHERE id = p_job_id FOR UPDATE;
  IF NOT FOUND OR j.kind <> 'expand_scheme' OR j.status <> 'running' THEN RETURN false; END IF;
  IF jsonb_typeof(p_rows) <> 'array' OR jsonb_array_length(p_rows) > 1000 THEN RAISE EXCEPTION 'Invalid guidance'; END IF;
  FOR r IN SELECT value FROM jsonb_array_elements(p_rows) LOOP
    IF NOT EXISTS (SELECT 1 FROM public.questions WHERE id = (r->>'question_id')::uuid AND paper_id = j.paper_id AND teacher_id = j.teacher_id) THEN RAISE EXCEPTION 'Question not in paper'; END IF;
    INSERT INTO public.scheme_guidance(question_id, teacher_id, concept, accept, reject, keywords, approved, approved_at)
    VALUES ((r->>'question_id')::uuid, j.teacher_id, r->>'concept', ARRAY(SELECT jsonb_array_elements_text(r->'accept')), ARRAY(SELECT jsonb_array_elements_text(r->'reject')), ARRAY(SELECT jsonb_array_elements_text(r->'keywords')), false, NULL)
    ON CONFLICT (question_id) DO UPDATE SET concept = excluded.concept, accept = excluded.accept, reject = excluded.reject, keywords = excluded.keywords, approved = false, approved_at = NULL;
  END LOOP;
  UPDATE public.ai_jobs SET status = 'done', result = jsonb_build_object('questions', jsonb_array_length(p_rows)), error = NULL, locked_at = NULL WHERE id = j.id;
  RETURN true;
END; $$;
REVOKE ALL ON FUNCTION public.save_expanded_scheme(uuid,jsonb) FROM PUBLIC, anon, authenticated;
GRANT EXECUTE ON FUNCTION public.save_expanded_scheme(uuid,jsonb) TO service_role;