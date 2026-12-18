-- ════════════════════════════════════════════════════════════
-- FOH Menus (18 Dec 2026) — Alessandro through Send feedback (inbox b86c8e80):
-- "a section where we can upload and download (in PDF format) all the menus (ALC, BL,
-- wine list, drink list, set menus etc) ... so that if a guest is asking we can just
-- download the menu from the app and share it with them".
--
-- One row per menu the team can hand a guest. The PDF itself is in the public bucket
-- foh-menus (a guest opens the link we send them, so it must be public to read).
-- Reading the list needs nothing: anyone at the FOH home screen sees the live menus.
-- Writing is ONLY through the `menus` edge function (Management-section Employee ID or
-- a master code), which uses the service role — so there is no anon write policy here
-- and none on the bucket. Nothing is ever deleted: Remove sets active=false, and
-- Replace keeps the old file in the bucket under its old path.
-- Run once in the FOH Supabase project (paoaivwtkzujmrgrfjuq). Additive only.
-- ════════════════════════════════════════════════════════════
create table if not exists public.foh_menus (
  id          uuid primary key default gen_random_uuid(),
  venue_id    text not null default 'robertos-difc',
  cat         text not null check (cat in ('alc','bl','wine','drinks','set','other')),
  title       text not null check (length(trim(title)) between 1 and 80),
  path        text not null,
  bytes       bigint,
  sort        int not null default 0,
  active      boolean not null default true,
  uploaded_by text,
  uploaded_at timestamptz not null default now(),
  removed_by  text,
  removed_at  timestamptz,
  history     jsonb not null default '[]'::jsonb   -- earlier files of this menu: [{path,bytes,by,at}]
);
alter table public.foh_menus enable row level security;

drop policy if exists foh_menus_read on public.foh_menus;
create policy foh_menus_read on public.foh_menus
  for select to anon, authenticated using (active);

insert into storage.buckets (id, name, public, file_size_limit, allowed_mime_types)
values ('foh-menus', 'foh-menus', true, 31457280, array['application/pdf'])
on conflict (id) do nothing;

notify pgrst, 'reload schema';
