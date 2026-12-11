-- Calendar: allows several meetings / events / other entries on the same date.
-- Each entry gets its own id instead of the date being the key.
-- The day types that decide attendance (holiday, half-day, working) stay at one per date.
-- Run after 20261211_calendar_types_time.sql. Existing entries are kept.

alter table calendar_days add column if not exists id uuid not null default gen_random_uuid();
alter table calendar_days drop constraint if exists calendar_days_pkey;
alter table calendar_days add primary key (id);

create unique index if not exists calendar_days_one_day_type on calendar_days (date)
  where type in ('holiday', 'half-day', 'working');
create index if not exists calendar_days_date on calendar_days (date);
