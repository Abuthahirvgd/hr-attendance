-- Adds date of birth and department to employee profiles.
alter table public.profiles
  add column if not exists dob date,
  add column if not exists department text;
