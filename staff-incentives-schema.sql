-- Staff incentives (7 Dec 2026, Alessandro's "Tell us" 6b35af81) — FOH project. Already applied as migrations
-- incentives_simphony_daily, incentives_simphony_cfg and incentives_rules_reviews_payouts; this file records them.
-- Every table has RLS on and no policies: only the edge functions (service role) read or write them.
--   inc-sim  saves one Simphony day at a time, only when every person adds up to Simphony's Net Sales
--   inc      the board, My incentives and the managers' screen (rules, POS name links, review confirmations, payouts)
create table if not exists inc_sim_days (day date primary key, status text not null default 'read', read_at timestamptz not null default now(),
  total_gross numeric, total_disc numeric, total_net numeric, rev_daily_net numeric, reconciled boolean, employees int, item_rows int, note text,
  venue_id text not null default 'robertos-difc');
create table if not exists inc_sim_emp (sim_emp_id text primary key, sim_name text not null, emp_id text, linked_by text, linked_at timestamptz,
  first_seen date, last_seen date, not_ranked boolean not null default false);
create table if not exists inc_sim_items (day date not null, sim_emp_id text not null, major text not null default '', family text not null default '',
  item text not null, qty numeric not null default 0, gross numeric not null default 0, disc numeric not null default 0, net numeric not null default 0,
  primary key (day, sim_emp_id, major, family, item));
create table if not exists inc_sim_runs (id bigserial primary key, ran_at timestamptz not null default now(), outcome text not null,
  days_read int not null default 0, read_up_to date, note text);
create table if not exists inc_sim_cfg (key text primary key, val text not null, updated_at timestamptz not null default now());
-- inc_sim_cfg holds start_day and ingest_sha256 (the sha256 of the reader's secret; the secret itself is never stored here)
create table if not exists inc_rules (id text primary key, name text not null, kind text not null default 'month' check (kind in ('month','each')),
  pays_aed numeric, pays_text text, min_qty numeric, unit text not null default '', families text[] not null default '{}', items text[] not null default '{}',
  majors text[] not null default '{}', min_unit_net numeric, ready boolean not null default false, open_question text, sort int not null default 100,
  active boolean not null default true, updated_by text, updated_at timestamptz not null default now());
create table if not exists inc_review_ok (review_key text not null, emp_id text not null, ok boolean not null, decided_by text not null,
  decided_at timestamptz not null default now(), primary key (review_key, emp_id));
create table if not exists inc_payouts (month text not null, emp_id text not null, rule_id text not null, qty numeric, amount numeric not null,
  approved_by text not null, approved_at timestamptz not null default now(), primary key (month, emp_id, rule_id));
alter table inc_sim_days enable row level security; alter table inc_sim_emp enable row level security; alter table inc_sim_items enable row level security;
alter table inc_sim_runs enable row level security; alter table inc_sim_cfg enable row level security; alter table inc_rules enable row level security;
alter table inc_review_ok enable row level security; alter table inc_payouts enable row level security;
-- Seeded rules (from the poster; four still to agree — managers change them on the screen, not here):
-- sides (Side Dish group, AED 100, min 30, ready) · cocktails (Cocktails group, min 50) · premium (Fish Display, Crudo + 5 truffle dishes)
-- truffle (Truffle White 1g, 10 g, ready) · caviar (Caviar group, AED 50–100 each) · spirit (Alcoholic, AED 4,000+ net a bottle, AED 50 each)
