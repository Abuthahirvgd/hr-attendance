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
