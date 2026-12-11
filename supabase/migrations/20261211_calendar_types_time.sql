-- Calendar: adds the 'meeting' and 'other' types and an optional start time.
-- The time is India time and is used for meeting / event reminders (2 hours and 30 minutes before).
-- Run after 20261210_employee_self_edit.sql.

alter table calendar_days drop constraint if exists calendar_days_type_check;
alter table calendar_days add constraint calendar_days_type_check
  check (type in ('holiday','meeting','event','other','half-day','working'));

alter table calendar_days add column if not exists time time;
