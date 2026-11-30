-- 3 tries, then go through the topic again (Alessandro, 30 Nov 2026). Applied to FOH project 30 Nov 2026.
create table if not exists public.learn_study (
  id uuid primary key default gen_random_uuid(),
  emp_id text not null,
  name text,
  topic text not null,
  items int not null,
  started_at timestamptz not null default now(),
  finished_at timestamptz
);
create index if not exists learn_study_emp_topic on public.learn_study (emp_id, topic);
alter table public.learn_study enable row level security;   -- no policies: only the learn function's service role
