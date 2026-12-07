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
