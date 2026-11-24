-- Who signs in, and what each account spends on AI.
-- Run once in the Supabase SQL editor, after 0025.
--
-- sign_ins: one row each time someone signs in. Supabase Auth creates a row in auth.sessions
-- for every sign-in (refreshing a token does not), so a trigger there copies the user and time.
-- The trigger can never stop a sign-in: any error in it is swallowed.
-- Only the service role (the admin page) reads it; no IP address or browser details are kept.

create table if not exists public.sign_ins (
  id bigint generated always as identity primary key,
  user_id uuid not null references auth.users(id) on delete cascade,
  signed_in_at timestamptz not null default now()
);
create index if not exists sign_ins_user_time on public.sign_ins(user_id, signed_in_at desc);
alter table public.sign_ins enable row level security;
revoke all on public.sign_ins from anon, authenticated;
grant all on public.sign_ins to service_role;

create or replace function public.record_sign_in() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  begin
    insert into public.sign_ins (user_id, signed_in_at) values (new.user_id, coalesce(new.created_at, now()));
  exception when others then
    null; -- recording a sign-in must never block one
  end;
  return new;
end $$;

drop trigger if exists on_auth_session_created on auth.sessions;
create trigger on_auth_session_created after insert on auth.sessions
for each row execute function public.record_sign_in();

-- Sessions still open when this runs are the only earlier sign-ins Supabase keeps.
insert into public.sign_ins (user_id, signed_in_at)
select s.user_id, s.created_at from auth.sessions s
where s.created_at is not null
  and not exists (select 1 from public.sign_ins i where i.user_id = s.user_id and i.signed_in_at = s.created_at);

-- One row per account for the admin page: sign-ins and estimated AI spend (US$, Anthropic list prices).
-- Summed in the database, so it is not limited by how many ai_calls rows a request can fetch.
create or replace function public.admin_account_activity()
returns table (
  user_id uuid, email text, full_name text, school_name text,
  joined_at timestamptz, last_sign_in_at timestamptz,
  sign_ins_30d bigint, sign_ins_total bigint,
  spend_this_month numeric, spend_last_month numeric, spend_total numeric, ai_calls_total bigint
)
language sql stable security definer set search_path = public as $$
  select u.id, u.email::text, p.full_name, p.school_name, u.created_at,
    greatest(u.last_sign_in_at, (select max(signed_in_at) from public.sign_ins i where i.user_id = u.id)),
    (select count(*) from public.sign_ins i where i.user_id = u.id and i.signed_in_at >= now() - interval '30 days'),
    (select count(*) from public.sign_ins i where i.user_id = u.id),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id and c.created_at >= date_trunc('month', now())), 0),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id and c.created_at >= date_trunc('month', now()) - interval '1 month' and c.created_at < date_trunc('month', now())), 0),
    coalesce((select sum(c.cost_usd) from public.ai_calls c where c.teacher_id = u.id), 0),
    (select count(*) from public.ai_calls c where c.teacher_id = u.id)
  from auth.users u left join public.profiles p on p.id = u.id
  order by 11 desc, 6 desc nulls last;
$$;
revoke all on function public.admin_account_activity() from public, anon, authenticated;
grant execute on function public.admin_account_activity() to service_role;

-- Spend per account per month, for the CSV download.
create or replace function public.admin_monthly_spend()
returns table (user_id uuid, month date, ai_calls bigint, spend_usd numeric)
language sql stable security definer set search_path = public as $$
  select c.teacher_id, date_trunc('month', c.created_at)::date, count(*), coalesce(sum(c.cost_usd), 0)
  from public.ai_calls c group by 1, 2 order by 2 desc, 4 desc;
$$;
revoke all on function public.admin_monthly_spend() from public, anon, authenticated;
grant execute on function public.admin_monthly_spend() to service_role;
