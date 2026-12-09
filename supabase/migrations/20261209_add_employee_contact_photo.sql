-- Adds photo and email to employee profiles.
-- The email is a contact address only: employees still log in with their Employee ID.
alter table public.profiles
  add column if not exists photo_path text,          -- file in the private 'photos' bucket: <user id>/<time>.jpg
  add column if not exists email text;

-- Private bucket for employee photos. The admin uploads and replaces them;
-- each employee can see their own, and the admin can see everyone's.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

drop policy if exists "photo upload admin" on storage.objects;
drop policy if exists "photo update admin" on storage.objects;
drop policy if exists "photo delete admin" on storage.objects;
drop policy if exists "photo read own or admin" on storage.objects;

create policy "photo upload admin" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and public.is_admin());
create policy "photo update admin" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_admin());
create policy "photo delete admin" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and public.is_admin());
create policy "photo read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
