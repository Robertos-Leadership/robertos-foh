-- Cotoletta Night (Monday) and Sunday Social (Sunday): what Simphony says, per night.
-- 14 Dec 2026, asked by Alessandro Longhi (inbox c012d383). Read only.
-- Source: inc_sim_items / inc_sim_days, the daily 09:00 Simphony read, which already passed
-- its check against the day's net. A night with no row here has not been read yet.
-- Access: the Activations-family permission ('events'); money only with 'revenue'.
create or replace function public.fn_act_nights()
returns jsonb language plpgsql stable security definer set search_path = public
as $fn$
declare money boolean; out jsonb;
begin
  if not fn_has_module('events') then
    raise exception 'no access' using errcode = '42501';
  end if;
  money := fn_has_module('revenue');
  with def(k, dow, unit, cash, inside) as (values
    ('cotoletta', 1, '^Costoletta$',  '^Costoletta$',                   'r\.potato$'),
    ('sunday',    7, '^SundayBR@',    '^SB (Fd|N-Alc|Alc|Wine)@',       '^(SB|BR) [^@]+$')
  ), firsts as (
    select d.k, min(i.day) as first_day from def d
    join inc_sim_items i on extract(isodow from i.day) = d.dow and i.item ~ d.unit
    group by d.k having sum(i.qty) > 0
  ), nights as (
    select d.k, s.day, s.total_net, s.read_at,
      coalesce((select sum(qty) from inc_sim_items i where i.day = s.day and i.item ~ d.unit), 0) as sold,
      coalesce((select sum(gross) from inc_sim_items i where i.day = s.day and i.item ~ d.cash), 0) as gross,
      coalesce((select sum(disc) from inc_sim_items i where i.day = s.day and i.item ~ d.cash), 0) as disc,
      coalesce((select sum(net) from inc_sim_items i where i.day = s.day and i.item ~ d.cash), 0) as net,
      (select jsonb_object_agg(item, q) from (select item, sum(qty) q from inc_sim_items i where i.day = s.day and i.item ~ d.unit group by item having sum(qty) <> 0) a) as units,
      (select jsonb_object_agg(item, q) from (select item, sum(qty) q from inc_sim_items i where i.day = s.day and i.item ~ d.inside group by item having sum(qty) > 0) b) as inside
    from def d join firsts f on f.k = d.k
    join inc_sim_days s on extract(isodow from s.day) = d.dow and s.day >= f.first_day
    where s.status = 'read' and s.reconciled
  )
  select jsonb_object_agg(f.k, jsonb_build_object('first', f.first_day, 'nights', coalesce((
    select jsonb_agg(jsonb_build_object(
      'day', n.day, 'sold', n.sold, 'units', n.units, 'inside', n.inside, 'read_at', n.read_at,
      'off_share', case when n.gross > 0 then round(-n.disc / n.gross, 4) end,
      'gross', case when money then n.gross end, 'off', case when money then -n.disc end,
      'net', case when money then n.net end, 'day_net', case when money then n.total_net end
    ) order by n.day desc) from nights n where n.k = f.k), '[]'::jsonb)))
  into out from firsts f;
  return jsonb_build_object('money', money, 'nights', coalesce(out, '{}'::jsonb));
end $fn$;
revoke all on function public.fn_act_nights() from public, anon;
grant execute on function public.fn_act_nights() to authenticated;
