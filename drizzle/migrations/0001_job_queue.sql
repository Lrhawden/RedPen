
create or replace function public.claim_jobs(p_limit int)
returns setof public.ai_jobs
language plpgsql
security definer
set search_path = public
as $$
begin
  update public.ai_jobs set status = 'queued', locked_at = null
  where status = 'running' and locked_at < now() - interval '10 minutes';

  return query
  update public.ai_jobs j
  set status = 'running', locked_at = now(), attempts = j.attempts + 1
  where j.id in (
    select id from public.ai_jobs
    where status = 'queued' and run_after <= now()
    order by created_at
    limit p_limit
    for update skip locked
  )
  returning j.*;
end; $$;
revoke all on function public.claim_jobs(int) from public, anon, authenticated;
grant execute on function public.claim_jobs(int) to service_role;

-- Service-only key/value state (e.g. AI pause flag)
create table public.system_state (
  key text primary key,
  value jsonb not null default '{}',
  updated_at timestamptz not null default now()
);
grant all on public.system_state to service_role;
alter table public.system_state enable row level security;

alter table public.ai_jobs replica identity full;
alter publication supabase_realtime add table public.ai_jobs;
