-- Pay per batch (owner's pricing, December 2026): 2p a page uploaded, £2 at least per payment, a one-off £3
-- the first time a paper is paid for, a few free re-marks per assessment, then re-marks by the page.
-- Payment is by Stripe Checkout; nothing here holds card details.
--
-- billing_orders: one row per Checkout payment. Written only by the server (service role): a teacher can read
-- their own rows but never create or change one, so a row marked paid always came from Stripe.
-- billing_usage: what each confirmed paper or re-mark used of what was paid for its assessment.
-- scripts.billed_at: set the first time a student's paper is paid for, so reading it again counts as a re-mark.
-- billing_job_spend: what an assessment has spent on AI against what was paid for it, for the spend cap.
-- Billing only switches on when STRIPE_SECRET_KEY is set in Netlify; until then this changes nothing.
-- Run once in the Supabase SQL editor, after 0029.

create table if not exists public.billing_orders (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid references public.assessments(id) on delete set null,
  paper_id uuid references public.papers(id) on delete set null,
  pages int not null check (pages >= 0),
  setup_fee_pence int not null default 0 check (setup_fee_pence >= 0),
  amount_pence int not null check (amount_pence >= 0),
  status text not null default 'pending' check (status in ('pending', 'paid', 'expired')),
  stripe_session_id text unique,
  stripe_payment_intent text,
  created_at timestamptz not null default now(),
  paid_at timestamptz
);
create index if not exists billing_orders_assessment on public.billing_orders(assessment_id, status);
create index if not exists billing_orders_teacher on public.billing_orders(teacher_id, created_at desc);
alter table public.billing_orders enable row level security;
revoke all on public.billing_orders from anon, authenticated;
grant select on public.billing_orders to authenticated;
grant all on public.billing_orders to service_role;
drop policy if exists "own billing orders" on public.billing_orders;
create policy "own billing orders" on public.billing_orders for select to authenticated using (teacher_id = auth.uid());
-- Same private-preview rule as every other table (0014).
drop policy if exists "Private preview admins only" on public.billing_orders;
create policy "Private preview admins only" on public.billing_orders as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

create table if not exists public.billing_usage (
  id uuid primary key default gen_random_uuid(),
  teacher_id uuid not null references public.profiles(id) on delete cascade,
  assessment_id uuid not null references public.assessments(id) on delete cascade,
  script_id uuid references public.scripts(id) on delete set null,
  kind text not null check (kind in ('mark', 'remark_free', 'remark_paid')),
  pages int not null check (pages >= 0),
  created_at timestamptz not null default now()
);
create index if not exists billing_usage_assessment on public.billing_usage(assessment_id);
alter table public.billing_usage enable row level security;
revoke all on public.billing_usage from anon, authenticated;
grant select on public.billing_usage to authenticated;
grant all on public.billing_usage to service_role;
drop policy if exists "own billing usage" on public.billing_usage;
create policy "own billing usage" on public.billing_usage for select to authenticated using (teacher_id = auth.uid());
drop policy if exists "Private preview admins only" on public.billing_usage;
create policy "Private preview admins only" on public.billing_usage as restrictive for all to authenticated
  using (public.has_role(auth.uid(), 'admin')) with check (public.has_role(auth.uid(), 'admin'));

alter table public.scripts add column if not exists billed_at timestamptz;

-- A teacher may not mark their own paper as paid for: billed_at is the server's to set.
create or replace function public.protect_billed_at() returns trigger language plpgsql set search_path = public as $$
begin
  if new.billed_at is distinct from old.billed_at and coalesce(auth.role(), '') <> 'service_role' and current_user not in ('postgres', 'supabase_admin') then
    new.billed_at := old.billed_at;
  end if;
  return new;
end $$;
drop trigger if exists protect_billed_at on public.scripts;
create trigger protect_billed_at before update on public.scripts for each row execute function public.protect_billed_at();

-- AI spend (US$, list prices) of the assessment a job belongs to, and what has been paid for that assessment.
create or replace function public.billing_job_spend(p_job uuid)
returns table (assessment_id uuid, spent_usd numeric, paid_pence bigint)
language sql stable security definer set search_path = public as $$
  select s.assessment_id,
    coalesce((select sum(c.cost_usd) from public.ai_calls c join public.ai_jobs j2 on j2.id = c.job_id
              join public.scripts s2 on s2.id = j2.script_id where s2.assessment_id = s.assessment_id), 0),
    coalesce((select sum(o.amount_pence - o.setup_fee_pence) from public.billing_orders o
              where o.assessment_id = s.assessment_id and o.status = 'paid'), 0)
  from public.ai_jobs j join public.scripts s on s.id = j.script_id
  where j.id = p_job;
$$;
revoke all on function public.billing_job_spend(uuid) from public, anon, authenticated;
grant execute on function public.billing_job_spend(uuid) to service_role;
