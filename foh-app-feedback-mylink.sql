-- foh-app-feedback-mylink.sql — 9 Dec 2026
-- "Send feedback" hands the sender their own status page.
--
-- Until now a person only saw where their feedback got to if Francesco copied the link
-- in Admin -> Feedback and sent it by hand; the button said "you'll be told" and nothing
-- told them. This returns the sender's status-page token right after they send.
--
-- Guard: a link is only handed out for a name that sent an inbox item in the last
-- 15 minutes, so the button cannot be used to fetch anyone's page without sending.
-- The page shows what that name asked and what was done; the name is free text, the
-- same way the feedback itself is filed (trade-off agreed by Francesco, 9 Dec 2026).
-- Matching is the same as feedback_status / feedback_reply: who or any alias, trimmed,
-- case-insensitive. A person with no row yet gets one, exactly as Admin's link does.

create or replace function public.feedback_my_link(p_who text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $$
declare
  v_name text := btrim(coalesce(p_who, ''));
  v_key  text := lower(btrim(coalesce(p_who, '')));
  v_tok  text;
begin
  if length(v_name) < 2 or length(v_name) > 80 then
    return jsonb_build_object('ok', false, 'error', 'name');
  end if;
  if not exists (
    select 1 from app_feedback_inbox
     where lower(btrim(who)) = v_key and created_at > now() - interval '15 minutes'
  ) then
    return jsonb_build_object('ok', false, 'error', 'not_sent');
  end if;
  select token into v_tok from app_feedback_people p
   where lower(btrim(p.who)) = v_key
      or v_key = any(array(select lower(btrim(a)) from unnest(coalesce(p.aliases, '{}')) a))
   order by (lower(btrim(p.who)) = v_key) desc, p.created_at
   limit 1;
  if v_tok is null then
    insert into app_feedback_people (who) values (v_name) returning token into v_tok;
  end if;
  return jsonb_build_object('ok', true, 'token', v_tok);
end $$;

revoke all on function public.feedback_my_link(text) from public;
grant execute on function public.feedback_my_link(text) to anon, authenticated;
