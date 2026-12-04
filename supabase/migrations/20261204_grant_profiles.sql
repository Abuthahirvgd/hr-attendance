-- Table permissions for profiles. Row-level security still decides which rows each user can read or change.
-- Fixes "permission denied for table profiles" when the admin adds or edits an employee.
grant select, insert, update, delete on public.profiles to service_role;
grant select, update on public.profiles to authenticated;
