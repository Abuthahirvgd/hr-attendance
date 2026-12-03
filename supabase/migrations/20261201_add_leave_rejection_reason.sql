alter table public.leave_requests
  add column if not exists rejection_reason text;
