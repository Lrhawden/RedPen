create or replace function public.grant_named_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null
     and lower(new.email) in ('lrhawden@gmail.com','scirevisionlm@gmail.com') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;
revoke execute on function public.grant_named_admins() from public, anon, authenticated;
create trigger on_auth_user_admin_grant
after insert or update of email_confirmed_at on auth.users
for each row execute function public.grant_named_admins();