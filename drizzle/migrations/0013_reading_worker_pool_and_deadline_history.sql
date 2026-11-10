ALTER TABLE public.worker_runs ADD COLUMN caller_timeout_ms integer;
ALTER TABLE public.worker_runs ADD COLUMN finished_before_caller_timeout boolean;
COMMENT ON COLUMN public.worker_runs.caller_timeout_ms IS 'pg_net caller timeout for this worker request, in milliseconds.';
COMMENT ON COLUMN public.worker_runs.finished_before_caller_timeout IS 'True when the worker recorded completion before the pg_net caller timeout; null for an interrupted run.';
CREATE OR REPLACE FUNCTION public.chain_worker(p_url text,p_secret text,p_depth integer) RETURNS void LANGUAGE plpgsql SECURITY DEFINER SET search_path=public,extensions AS $$
BEGIN
 PERFORM net.http_post(url:=p_url,headers:=jsonb_build_object('Authorization','Bearer '||p_secret,'Content-Type','application/json'),body:=jsonb_build_object('depth',p_depth),timeout_milliseconds:=280000);
END; $$;
REVOKE ALL ON FUNCTION public.chain_worker(text,text,integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.chain_worker(text,text,integer) TO service_role;