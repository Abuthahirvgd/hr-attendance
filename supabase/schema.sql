create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  employee_id text unique not null,
  name text not null,
  designation text,
  department text,
  phone text,
  dob date,
  photo_path text,          -- file in the private 'photos' bucket: <user id>/<time>.jpg
  email text,               -- contact email only; login is the Employee ID
  role text not null default 'employee' check (role in ('admin','employee')),
  active boolean not null default true,
  joined_on date default current_date,
  created_at timestamptz default now()
);

create table attendance (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  date date not null default ((now() at time zone 'Asia/Kolkata')::date),
  check_in timestamptz not null default now(),
  check_out timestamptz,
  selfie_path text,
  unique (user_id, date)
);

create table leave_requests (
  id bigint generated always as identity primary key,
  user_id uuid not null references profiles(id) on delete cascade,
  from_date date not null,
  to_date date not null,
  type text not null default 'Casual',
  reason text,
  status text not null default 'pending' check (status in ('pending','approved','rejected')),
  created_at timestamptz default now(),
  reviewed_at timestamptz,
  rejection_reason text
);

-- Several meetings / events / other entries can share a date;
-- the day types that decide attendance (holiday, half-day, working) are one per date.
create table calendar_days (
  id uuid primary key default gen_random_uuid(),
  date date not null,
  type text not null check (type in ('holiday','meeting','event','other','half-day','working')),
  title text,
  time time -- optional start time (India time), used for reminders
);
create unique index calendar_days_one_day_type on calendar_days (date) where type in ('holiday', 'half-day', 'working');
create index calendar_days_date on calendar_days (date);

-- Admin check (security definer avoids the "infinite recursion" RLS error)
create or replace function public.is_admin() returns boolean
language sql stable security definer set search_path = public as $$
  select exists (select 1 from profiles where id = auth.uid() and role = 'admin' and active);
$$;

-- Table permissions (row-level security below still decides which rows each user can use)
grant select, insert, update, delete on public.profiles to service_role;
grant select, update on public.profiles to authenticated;

alter table profiles enable row level security;
alter table attendance enable row level security;
alter table leave_requests enable row level security;
alter table calendar_days enable row level security;

create policy "profiles read" on profiles for select to authenticated
  using (id = auth.uid() or public.is_admin());
create policy "profiles admin update" on profiles for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "attendance read" on attendance for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
-- no insert/update policy on purpose: attendance is written only by the functions below

create policy "leave read" on leave_requests for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
create policy "leave insert own" on leave_requests for insert to authenticated
  with check (user_id = auth.uid() and status = 'pending');
create policy "leave admin update" on leave_requests for update to authenticated
  using (public.is_admin()) with check (public.is_admin());

create policy "calendar read" on calendar_days for select to authenticated using (true);
create policy "calendar admin write" on calendar_days for all to authenticated
  using (public.is_admin()) with check (public.is_admin());

-- Attendance functions (time is set by the server, so it cannot be faked)
create or replace function public.mark_attendance(p_path text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if not exists (select 1 from profiles where id = auth.uid() and active) then
    raise exception 'Account is not active';
  end if;
  insert into attendance (user_id, selfie_path) values (auth.uid(), p_path);
exception when unique_violation then
  raise exception 'Attendance already marked today';
end $$;

create or replace function public.check_out() returns void
language plpgsql security definer set search_path = public as $$
begin
  update attendance set check_out = now()
  where user_id = auth.uid()
    and date = (now() at time zone 'Asia/Kolkata')::date
    and check_out is null;
  if not found then raise exception 'No open check-in for today'; end if;
end $$;

revoke execute on function public.mark_attendance(text) from public, anon;
revoke execute on function public.check_out() from public, anon;
grant execute on function public.mark_attendance(text) to authenticated;
grant execute on function public.check_out() to authenticated;

-- Private bucket for selfies
insert into storage.buckets (id, name, public) values ('selfies', 'selfies', false)
on conflict (id) do nothing;

create policy "selfie upload own folder" on storage.objects for insert to authenticated
  with check (bucket_id = 'selfies' and (storage.foldername(name))[1] = auth.uid()::text);
create policy "selfie read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'selfies' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Private bucket for employee photos: the admin manages everyone's; each employee manages their own folder.
insert into storage.buckets (id, name, public) values ('photos', 'photos', false)
on conflict (id) do nothing;

create policy "photo upload own or admin" on storage.objects for insert to authenticated
  with check (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "photo update admin" on storage.objects for update to authenticated
  using (bucket_id = 'photos' and public.is_admin());
create policy "photo delete own or admin" on storage.objects for delete to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));
create policy "photo read own or admin" on storage.objects for select to authenticated
  using (bucket_id = 'photos' and ((storage.foldername(name))[1] = auth.uid()::text or public.is_admin()));

-- Employees edit their own name, email, phone, date of birth and photo only through these functions
-- (there is no employee update policy on profiles, so ID, department, designation, joining date and role stay admin-only).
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

-- Work allocation: admin assigns tasks, employees update status and progress notes.

create table if not exists public.tasks (
  id bigint generated always as identity primary key,
  title text not null check (length(trim(title)) > 0),
  description text,
  assigned_to uuid not null references public.profiles(id) on delete cascade,
  assigned_by uuid default auth.uid() references public.profiles(id) on delete set null,
  priority text not null default 'medium' check (priority in ('low', 'medium', 'high')),
  due_date date,
  status text not null default 'assigned' check (status in ('assigned', 'in_progress', 'completed')),
  note text,                          -- latest progress note from the employee
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now(),
  started_at timestamptz,             -- first time it moved to in progress
  completed_at timestamptz            -- when it was completed (cleared if reopened)
);
create index if not exists tasks_assigned_to_idx on public.tasks (assigned_to, status);

-- Keeps the time stamps right, whoever changes the task.
create or replace function public.tasks_touch() returns trigger
language plpgsql as $$
begin
  new.updated_at := now();
  if new.status = 'in_progress' and new.started_at is null then new.started_at := now(); end if;
  if new.status = 'completed' then
    if tg_op = 'INSERT' or old.status is distinct from 'completed' then new.completed_at := now(); end if;
  else
    new.completed_at := null;
  end if;
  return new;
end $$;

drop trigger if exists tasks_touch on public.tasks;
create trigger tasks_touch before insert or update on public.tasks
  for each row execute function public.tasks_touch();

-- Table permissions; the row rules below decide which rows each user can use.
grant select, insert, update, delete on public.tasks to authenticated;
grant select, insert, update, delete on public.tasks to service_role;

alter table public.tasks enable row level security;
drop policy if exists "tasks read" on public.tasks;
create policy "tasks read" on public.tasks for select to authenticated
  using (assigned_to = auth.uid() or public.is_admin());
drop policy if exists "tasks admin write" on public.tasks;
create policy "tasks admin write" on public.tasks for all to authenticated
  using (public.is_admin()) with check (public.is_admin());
-- No employee update policy on purpose: employees change only status and note, through the function below.

create or replace function public.update_my_task(p_id bigint, p_status text, p_note text) returns void
language plpgsql security definer set search_path = public as $$
begin
  if p_status not in ('assigned', 'in_progress', 'completed') then raise exception 'Invalid status'; end if;
  update tasks set status = p_status, note = nullif(trim(p_note), '')
  where id = p_id and assigned_to = auth.uid();
  if not found then raise exception 'Task not found'; end if;
end $$;

revoke execute on function public.update_my_task(bigint, text, text) from public, anon;
grant execute on function public.update_my_task(bigint, text, text) to authenticated;

-- Admin manual attendance: the admin can enter or correct check-in / check-out times
-- (for example when an employee forgot to check out). Every change is marked and logged.

-- 1. Mark which times were entered by the admin, and the latest change.
alter table public.attendance
  add column if not exists check_in_by_admin boolean not null default false,
  add column if not exists check_out_by_admin boolean not null default false,
  add column if not exists edited_by uuid references public.profiles(id) on delete set null,
  add column if not exists edited_at timestamptz,
  add column if not exists edit_reason text;

-- 2. Audit log: one row per admin change, keeping the old and new times.
create table if not exists public.attendance_edits (
  id bigint generated always as identity primary key,
  attendance_id bigint references public.attendance(id) on delete set null,
  user_id uuid not null references public.profiles(id) on delete cascade,
  date date not null,
  old_check_in timestamptz,             -- null when the admin created the day
  old_check_out timestamptz,
  new_check_in timestamptz not null,
  new_check_out timestamptz,
  reason text not null,
  edited_by uuid references public.profiles(id) on delete set null,
  edited_at timestamptz not null default now()
);
create index if not exists attendance_edits_user_date_idx on public.attendance_edits (user_id, date);

grant select on public.attendance_edits to authenticated;
grant select, insert, update, delete on public.attendance_edits to service_role;

alter table public.attendance_edits enable row level security;
drop policy if exists "attendance edits read" on public.attendance_edits;
create policy "attendance edits read" on public.attendance_edits for select to authenticated
  using (user_id = auth.uid() or public.is_admin());
-- No write policy on purpose: rows are written only by admin_set_attendance below.

-- 3. The only way to enter times by hand. Admin only; times are India time on the given date.
--    p_out may be null (still working / unknown). Creates the day if there is no record.
create or replace function public.admin_set_attendance(
  p_user uuid, p_date date, p_in timestamptz, p_out timestamptz, p_reason text
) returns void
language plpgsql security definer set search_path = public as $$
declare
  tz constant text := 'Asia/Kolkata';
  r attendance%rowtype;
  in_changed boolean;
  out_changed boolean;
  why text := nullif(trim(p_reason), '');
begin
  if not public.is_admin() then raise exception 'Only an admin can change attendance'; end if;
  if why is null then raise exception 'Enter a reason for the change'; end if;
  if p_in is null then raise exception 'Enter the check-in time'; end if;
  if not exists (select 1 from profiles where id = p_user and role = 'employee') then
    raise exception 'Employee not found';
  end if;
  if p_date > (now() at time zone tz)::date then raise exception 'You cannot enter attendance for a future date'; end if;
  if (p_in at time zone tz)::date <> p_date then raise exception 'Check-in must be on the selected date'; end if;
  if p_in > now() then raise exception 'Check-in cannot be in the future'; end if;
  if p_out is not null then
    if (p_out at time zone tz)::date <> p_date then raise exception 'Check-out must be on the selected date'; end if;
    if p_out <= p_in then raise exception 'Check-out must be after check-in'; end if;
    if p_out > now() then raise exception 'Check-out cannot be in the future'; end if;
  end if;

  select * into r from attendance where user_id = p_user and date = p_date for update;

  if not found then
    insert into attendance (user_id, date, check_in, check_out, selfie_path,
                            check_in_by_admin, check_out_by_admin, edited_by, edited_at, edit_reason)
    values (p_user, p_date, p_in, p_out, null,
            true, p_out is not null, auth.uid(), now(), why)
    returning * into r;
    insert into attendance_edits (attendance_id, user_id, date, new_check_in, new_check_out, reason, edited_by)
    values (r.id, p_user, p_date, p_in, p_out, why, auth.uid());
    return;
  end if;

  in_changed := r.check_in is distinct from p_in;
  out_changed := r.check_out is distinct from p_out;
  if not in_changed and not out_changed then raise exception 'Nothing changed'; end if;

  update attendance set
    check_in = p_in,
    check_out = p_out,
    check_in_by_admin = check_in_by_admin or in_changed,
    check_out_by_admin = case when p_out is null then false else check_out_by_admin or out_changed end,
    edited_by = auth.uid(),
    edited_at = now(),
    edit_reason = why
  where id = r.id;

  insert into attendance_edits (attendance_id, user_id, date, old_check_in, old_check_out, new_check_in, new_check_out, reason, edited_by)
  values (r.id, p_user, p_date, r.check_in, r.check_out, p_in, p_out, why, auth.uid());
end $$;

revoke execute on function public.admin_set_attendance(uuid, date, timestamptz, timestamptz, text) from public, anon;
grant execute on function public.admin_set_attendance(uuid, date, timestamptz, timestamptz, text) to authenticated;
