CREATE TABLE public.worker_runs (
 id uuid PRIMARY KEY DEFAULT gen_random_uuid(),
 teacher_id uuid,
 started_at timestamptz NOT NULL DEFAULT now(),
 ended_at timestamptz,
 depth integer NOT NULL DEFAULT 0,
 processed integer NOT NULL DEFAULT 0,
 chained boolean NOT NULL DEFAULT false,
 outcome text NOT NULL DEFAULT 'running'
);
GRANT SELECT ON public.worker_runs TO authenticated;
GRANT ALL ON public.worker_runs TO service_role;
ALTER TABLE public.worker_runs ENABLE ROW LEVEL SECURITY;
CREATE POLICY "Admins read worker runs" ON public.worker_runs FOR SELECT TO authenticated USING (public.has_role(auth.uid(), 'admin'));
CREATE INDEX worker_runs_started_idx ON public.worker_runs(started_at DESC);
ALTER TABLE public.ai_calls ADD COLUMN cost_credits numeric;
ALTER TABLE public.ai_calls ADD COLUMN cost_source text;
COMMENT ON COLUMN public.ai_calls.cost_usd IS 'Only populated from an explicitly USD-denominated gateway response; never convert workspace credits without a verified rate.';
CREATE OR REPLACE FUNCTION public.acquire_worker_lease(p_seconds integer) RETURNS uuid LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
DECLARE token uuid := gen_random_uuid(); acquired boolean;
BEGIN
 INSERT INTO public.system_state(key,value,updated_at)
 VALUES ('worker_lease',jsonb_build_object('token',token,'until',now()+make_interval(secs=>p_seconds)),now())
 ON CONFLICT(key) DO UPDATE SET value=excluded.value,updated_at=now()
 WHERE coalesce((public.system_state.value->>'until')::timestamptz,'-infinity'::timestamptz)<now();
 acquired := found;
 RETURN CASE WHEN acquired THEN token ELSE NULL END;
END; $$;
REVOKE ALL ON FUNCTION public.acquire_worker_lease(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.acquire_worker_lease(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.release_worker_lease(p_token uuid) RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$
 DELETE FROM public.system_state WHERE key='worker_lease' AND value->>'token'=p_token::text;
$$;
REVOKE ALL ON FUNCTION public.release_worker_lease(uuid) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.release_worker_lease(uuid) TO service_role;
CREATE OR REPLACE FUNCTION public.release_worker_lease() RETURNS void LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT NULL::void; $$;
COMMENT ON FUNCTION public.try_worker_lease(integer) IS 'DEPRECATED: replaced by acquire_worker_lease(integer), which returns an ownership token.';
COMMENT ON FUNCTION public.release_worker_lease() IS 'DEPRECATED: no-op; token required to avoid releasing another run''s lease.';
CREATE OR REPLACE FUNCTION public.claim_jobs(p_limit integer) RETURNS SETOF public.ai_jobs LANGUAGE plpgsql SECURITY DEFINER SET search_path=public AS $$
BEGIN
 UPDATE public.ai_jobs SET status='queued',locked_at=NULL WHERE status='running' AND locked_at < now()-interval '4 minutes';
 RETURN QUERY UPDATE public.ai_jobs j SET status='running',locked_at=now(),attempts=j.attempts+1
 WHERE j.id IN (SELECT id FROM public.ai_jobs WHERE status='queued' AND run_after<=now() ORDER BY created_at LIMIT p_limit FOR UPDATE SKIP LOCKED) RETURNING j.*;
END; $$;
REVOKE ALL ON FUNCTION public.claim_jobs(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.claim_jobs(integer) TO service_role;
CREATE OR REPLACE FUNCTION public.chain_worker(p_url text,p_secret text,p_depth integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
BEGIN
 PERFORM net.http_post(url:=p_url,headers:=jsonb_build_object('Authorization','Bearer '||p_secret,'Content-Type','application/json'),body:=jsonb_build_object('depth',p_depth),timeout_milliseconds:=150000);
END; $$;
REVOKE ALL ON FUNCTION public.chain_worker(text,text,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chain_worker(text,text,integer) TO service_role;