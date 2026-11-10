create or replace function public.private_preview_admin_signup()
returns trigger
language plpgsql
security definer
set search_path = public
as $$
begin
  if new.email is null or lower(new.email) not in ('lrhawden@gmail.com', 'scirevisionlm@gmail.com') then
    raise exception 'ScanMark is currently limited to the two administrator accounts';
  end if;
  return new;
end;
$$;
revoke execute on function public.private_preview_admin_signup() from public, anon, authenticated;
create trigger on_auth_user_private_preview
before insert on auth.users
for each row execute function public.private_preview_admin_signup();

do $$
declare
  r record;
begin
  for r in select distinct tablename from pg_policies where schemaname = 'public' loop
    execute format(
      'create policy "Private preview admins only" on public.%I as restrictive for all to authenticated using (public.has_role(auth.uid(), ''admin'')) with check (public.has_role(auth.uid(), ''admin''))',
      r.tablename
    );
  end loop;
end;
$$;

create policy "Private preview admins only"
on storage.objects
as restrictive
for all
to authenticated
using (
  bucket_id in ('papers', 'scans', 'crops', 'exports')
  and public.has_role(auth.uid(), 'admin')
)
with check (
  bucket_id in ('papers', 'scans', 'crops', 'exports')
  and public.has_role(auth.uid(), 'admin')
);