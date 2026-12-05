create table profiles (
  id uuid primary key references auth.users(id) on delete cascade,
  employee_id text unique not null,
  name text not null,
  designation text,
  department text,
  phone text,
  dob date,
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

create table calendar_days (
  date date primary key,
  type text not null check (type in ('holiday','working','half-day','event')),
  title text
);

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
