-- Aperitivo drinks in the Beverage corner (Giorgia, 17 Dec 2026).
-- A beverage row is either a package (as before) or an aperitivo option.
-- Every existing row becomes 'package', so nothing already quoted changes.
alter table public.event_bev_packages
  add column if not exists section text not null default 'package';
alter table public.event_bev_packages
  drop constraint if exists event_bev_packages_section_ck;
alter table public.event_bev_packages
  add constraint event_bev_packages_section_ck check (section in ('package','aperitivo'));
notify pgrst, 'reload schema';
