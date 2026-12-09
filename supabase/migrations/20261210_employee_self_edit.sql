-- Lets employees edit their own name, email, phone, date of birth and photo.
-- Employee ID, department, designation, joining date, role and active stay admin-only:
-- the profiles table still has no update policy for employees, so these functions are the only way in.
-- Run after 20261209_add_employee_contact_photo.sql.

create or replace function public.update_my_profile(p_name text, p_email text, p_phone text, p_dob date)
returns void language plpgsql security definer set search_path = public as $$
declare
  v_name text := nullif(trim(p_name), '');
  v_email text := lower(nullif(trim(p_email), ''));
begin
  if not exists (select 1 from profiles where id = auth.uid() and active) then
    raise exception 'Your account is not active';
  end if;
  if v_name is null then raise exception 'Name is required'; end if;
  if v_email is not null and v_email !~ '^[^\s@]+@[^\s@]+\.[^\s@]+$' then
    raise exception 'Email is not a valid address';
  end if;
  if p_dob is not null and p_dob > current_date then
    raise exception 'Date of birth cannot be in the future';
  end if;
  update profiles
     set name = v_name, email = v_email, phone = nullif(trim(p_phone), ''), dob = p_dob
   where id = auth.uid();
end $$;

-- Sets (or clears, with null) the signed-in user's photo. The file must be in their own folder.
create or replace function public.set_my_photo(p_path text)
returns void language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and active) then
    raise exception 'Your account is not active';
  end if;
  if p_path is not null and split_part(p_path, '/', 1) <> auth.uid()::text then
    raise exception 'Photo must be in your own folder';
  end if;
  update profiles set photo_path = p_path where id = auth.uid();
end $$;

revoke execute on function public.update_my_profile(text, text, text, date) from public, anon;
revoke execute on function public.set_my_photo(text) from public, anon;
grant execute on function public.update_my_profile(text, text, text, date) to authenticated;
grant execute on function public.set_my_photo(text) to authenticated;

-- Photos: the admin can manage everyone's; each employee can upload and delete files in their own folder.
drop policy if exists "photo upload admin" on storage.objects;
drop policy if exists "photo delete admin" on storage.objects;
drop policy if exists "photo upload own or admin" on storage.objects;
drop policy if exists "photo delete own or admin" on storage.objects;

create policy "photo upload own or admin" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "photo delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
