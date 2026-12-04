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
