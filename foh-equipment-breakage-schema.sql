-- FOH EQUIPMENT — breakage of the month. Applied 30 Dec 2026 (migration foh_equipment_breakage).
-- No DELETE policy: a line taken off is marked removed_at and can be put back.
create table if not exists public.foh_equipment_breakage (
  id uuid primary key default gen_random_uuid(),
  venue_id text not null default 'robertos-difc',
  month date not null,                                    -- last day of the month
  equipment_id uuid references public.foh_equipment(id),  -- null = not on the equipment list
  section text not null default '',
  name text not null check (length(trim(name)) > 0),
  qty numeric not null check (qty > 0),
  price numeric check (price is null or price > 0),       -- AED each when written down; null = no price
  reason text not null default '',
  source text not null default '',                        -- file name when it came from an Excel
  recorded_by text not null default '',
  recorded_by_name text not null default '',
  removed_at timestamptz,
  removed_by_name text not null default '',
  created_at timestamptz not null default now(),
  updated_at timestamptz not null default now()
);
create index if not exists foh_equipment_breakage_month on public.foh_equipment_breakage (venue_id, month);
alter table public.foh_equipment_breakage enable row level security;
create policy eqb_read on public.foh_equipment_breakage for select using (true);
create policy eqb_ins on public.foh_equipment_breakage for insert with check (true);
create policy eqb_upd on public.foh_equipment_breakage for update using (true) with check (true);
