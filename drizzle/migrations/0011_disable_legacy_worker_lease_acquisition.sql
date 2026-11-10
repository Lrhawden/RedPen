CREATE OR REPLACE FUNCTION public.try_worker_lease(p_seconds integer) RETURNS boolean LANGUAGE sql SECURITY DEFINER SET search_path=public AS $$ SELECT false; $$;
COMMENT ON FUNCTION public.try_worker_lease(integer) IS 'DEPRECATED: disabled so older deployments cannot acquire tokenless leases; use acquire_worker_lease(integer).';
REVOKE ALL ON FUNCTION public.try_worker_lease(integer) FROM public,anon,authenticated;
GRANT EXECUTE ON FUNCTION public.try_worker_lease(integer) TO service_role;