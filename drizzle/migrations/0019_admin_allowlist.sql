-- Who may sign up, and who becomes an administrator on confirming their email.
-- During the private preview these are the same list: only administrators can use the app.
-- To change the list, edit both functions in a new migration and run it in the Supabase SQL editor.
create or replace function public.grant_named_admins() returns trigger
language plpgsql security definer set search_path = public as $$
begin
  if new.email_confirmed_at is not null
     and lower(new.email) in ('joe.azar15@gmail.com', 'lrhawden@gmail.com') then
    insert into public.user_roles (user_id, role) values (new.id, 'admin') on conflict do nothing;
  end if;
  return new;
end $$;

create or replace function public.private_preview_admin_signup()
returns trigger language plpgsql security definer set search_path = public as $$
begin
  if new.email is null or lower(new.email) not in ('joe.azar15@gmail.com', 'lrhawden@gmail.com') then
    raise exception 'ScanMark is currently limited to its administrator accounts';
  end if;
  return new;
end;
$$;
