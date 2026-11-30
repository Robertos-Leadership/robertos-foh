-- FOH Training calendar (30 Nov 2026) — Alessandro Longhi's Send feedback idea (inbox b5d2fd17).
-- Each month: the training calendar (photos / PDFs) and the trainings in it, each with its attendance
-- (signed sheets as photos / PDFs, and optionally the names ticked from the FOH staff list).
-- RLS on and NO policies: everything goes through the `tcal` edge function (service role), which decides who
-- may add or remove. The bucket is private; the function hands out short-lived signed links.
-- Nothing is ever hard-deleted from the app: "Remove" sets removed_at, "Put back" clears it.

create table if not exists public.tc_trainings (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null default 'robertos-difc',
  month       text not null check (month ~ '^\d{4}-\d{2}$'),
  day         date,
  title       text not null check (length(trim(title)) between 1 and 160),
  attended    jsonb not null default '[]'::jsonb,
  by          text,
  at          timestamptz not null default now(),
  removed_at  timestamptz,
  removed_by  text
);
create index if not exists tc_trainings_month on public.tc_trainings (venue_id, month);

create table if not exists public.tc_files (
  id           uuid primary key default gen_random_uuid(),
  venue_id     text not null default 'robertos-difc',
  month        text not null check (month ~ '^\d{4}-\d{2}$'),
  kind         text not null check (kind in ('calendar','attendance')),
  training_id  uuid references public.tc_trainings(id),
  path         text not null unique,
  name         text,
  mime         text,
  bytes        integer,
  by           text,
  at           timestamptz not null default now(),
  removed_at   timestamptz,
  removed_by   text,
  check ((kind = 'attendance') = (training_id is not null))
);
create index if not exists tc_files_month on public.tc_files (venue_id, month);

alter table public.tc_trainings enable row level security;
alter table public.tc_files enable row level security;

insert into storage.buckets (id, name, public, file_size_limit)
values ('training-calendar', 'training-calendar', false, 20971520)
on conflict (id) do nothing;

notify pgrst, 'reload schema';
