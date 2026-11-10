alter table public.ai_jobs drop constraint if exists ai_jobs_status_check;
alter table public.ai_jobs add constraint ai_jobs_status_check check (status in ('queued','running','done','failed','parked'));
alter table public.scripts drop constraint if exists scripts_status_check;
alter table public.scripts add constraint scripts_status_check check (status in ('pending','reading','marking','refereeing','feedback','marked','reviewed','error','stuck'));

-- Old-style parked jobs (queued, pushed 6h out, no error) become explicit parked rows.
update public.ai_jobs set status = 'parked', error = coalesce(error, 'No handler for job kind ' || kind)
where status = 'queued' and run_after > now() + interval '1 hour';

-- Single-flight worker lease
create or replace function public.try_worker_lease(p_seconds int)
returns boolean language plpgsql security definer set search_path = public as $$
begin
  insert into public.system_state(key, value, updated_at)
  values ('worker_lease', jsonb_build_object('until', now() + make_interval(secs => p_seconds)), now())
  on conflict (key) do update set value = excluded.value, updated_at = now()
  where (public.system_state.value->>'until')::timestamptz < now();
  return found;
end; $$;
revoke all on function public.try_worker_lease(int) from public, anon, authenticated;
grant execute on function public.try_worker_lease(int) to service_role;

create or replace function public.release_worker_lease()
returns void language sql security definer set search_path = public as $$
  delete from public.system_state where key = 'worker_lease';
$$;
revoke all on function public.release_worker_lease() from public, anon, authenticated;
grant execute on function public.release_worker_lease() to service_role;

create or replace function public.count_ready_jobs()
returns int language sql stable security definer set search_path = public as $$
  select count(*)::int from public.ai_jobs where status = 'queued' and run_after <= now();
$$;
revoke all on function public.count_ready_jobs() from public, anon, authenticated;
grant execute on function public.count_ready_jobs() to service_role;

-- Fire the next worker run from the database so it outlives the current request.
create or replace function public.chain_worker(p_url text, p_secret text, p_depth int)
returns void language plpgsql security definer set search_path = public, extensions as $$
begin
  perform net.http_post(
    url := p_url,
    headers := jsonb_build_object('Authorization', 'Bearer ' || p_secret, 'Content-Type', 'application/json'),
    body := jsonb_build_object('depth', p_depth),
    timeout_milliseconds := 5000);
end; $$;
revoke all on function public.chain_worker(text, text, int) from public, anon, authenticated;
grant execute on function public.chain_worker(text, text, int) to service_role;