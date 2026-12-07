-- foh-app-feedback-ask.sql  (7 Dec 2026)
-- "We need more from you": Admin -> Feedback can ask the person who sent an
-- item a question; they answer on their own status page (no login).
--
-- Additive only. app_feedback_work is untouched: a question is not a work
-- state, so its status / evidence rules stay exactly as they are.
-- The person never reaches this table directly. They answer through
-- feedback_reply(), which only accepts an answer for an item THEY sent,
-- resolved from their own status-page token, once.

create table if not exists public.app_feedback_ask (
  id         uuid primary key default gen_random_uuid(),
  topic      text not null default 'inbox',
  qkey       text not null,
  venue_id   text not null default 'robertos-difc',
  question   text not null check (length(btrim(question)) between 1 and 1000),
  asked_by   text,
  asked_at   timestamptz not null default now(),
  reply      text check (reply is null or length(btrim(reply)) between 1 and 2000),
  replied_at timestamptz
);
create index if not exists app_feedback_ask_item on public.app_feedback_ask (topic, qkey);

alter table public.app_feedback_ask enable row level security;
drop policy if exists app_feedback_ask_all on public.app_feedback_ask;
create policy app_feedback_ask_all on public.app_feedback_ask
  for all to authenticated using (true) with check (true);

create or replace function public.feedback_reply(p_token text, p_ask uuid, p_reply text)
returns jsonb
language plpgsql
security definer
set search_path to 'public'
as $function$
declare
  v_names text[];
  v_ask   app_feedback_ask%rowtype;
  v_txt   text := btrim(coalesce(p_reply, ''));
begin
  select array(select lower(btrim(n)) from unnest(array[who] || coalesce(aliases, '{}')) n)
    into v_names from app_feedback_people where token = p_token;
  if v_names is null then
    return jsonb_build_object('ok', false, 'error', 'link');
  end if;

  select a.* into v_ask
    from app_feedback_ask a
    join app_feedback_inbox i on a.topic = 'inbox' and i.id::text = a.qkey
   where a.id = p_ask and lower(btrim(i.who)) = any(v_names);
  if v_ask.id is null then
    return jsonb_build_object('ok', false, 'error', 'not_yours');
  end if;
  if v_ask.reply is not null then
    return jsonb_build_object('ok', false, 'error', 'already', 'replied_at', v_ask.replied_at);
  end if;
  if length(v_txt) < 1 or length(v_txt) > 2000 then
    return jsonb_build_object('ok', false, 'error', 'length');
  end if;

  update app_feedback_ask set reply = v_txt, replied_at = now()
   where id = v_ask.id and reply is null;
  return jsonb_build_object('ok', true, 'replied_at', now());
end $function$;

revoke all on function public.feedback_reply(text, uuid, text) from public;
grant execute on function public.feedback_reply(text, uuid, text) to anon, authenticated;

-- feedback_status: identical to the shipped version except each inbox item now
-- also carries 'asks' (the questions we asked on it, with their answers).
create or replace function public.feedback_status(p_token text)
 returns jsonb
 language plpgsql
 stable security definer
 set search_path to 'public'
as $function$
declare
  v_who text;
  v_names text[];
  v_out jsonb;
begin
  select who, array(select lower(btrim(n)) from unnest(array[who] || coalesce(aliases, '{}')) n)
    into v_who, v_names from app_feedback_people where token = p_token;
  if v_who is null then
    return jsonb_build_object('ok', false);
  end if;

  select jsonb_build_object(
    'ok', true,
    'who', v_who,
    'submissions', coalesce((
      select jsonb_agg(jsonb_build_object(
               'topic', s.topic, 'answers', s.answers, 'created_at', s.created_at))
      from (
        select distinct on (f.topic) f.topic, f.answers, f.created_at
        from app_feedback f
        where lower(btrim(f.who)) = any(v_names)
        order by f.topic, f.created_at desc
      ) s
    ), '[]'::jsonb),
    'inbox', coalesce((
      select jsonb_agg(jsonb_build_object(
               'id', i.id, 'app', i.app, 'screen', i.screen, 'kind', i.kind,
               'body', i.body, 'created_at', i.created_at,
               'work', (select jsonb_build_object(
                          'status', w.status, 'what_changed', w.what_changed,
                          'build', w.build, 'check_line', w.check_line,
                          'verified_at', w.verified_at, 'updated_at', w.updated_at)
                        from app_feedback_work w
                        where w.topic = 'inbox' and w.qkey = i.id::text),
               'asks', coalesce((select jsonb_agg(jsonb_build_object(
                          'id', a.id, 'question', a.question, 'asked_by', a.asked_by,
                          'asked_at', a.asked_at, 'reply', a.reply, 'replied_at', a.replied_at)
                          order by a.asked_at)
                        from app_feedback_ask a
                        where a.topic = 'inbox' and a.qkey = i.id::text), '[]'::jsonb))
             order by i.created_at desc)
      from app_feedback_inbox i
      where lower(btrim(i.who)) = any(v_names)
    ), '[]'::jsonb),
    'work', coalesce((
      select jsonb_agg(jsonb_build_object(
               'topic', w.topic, 'qkey', w.qkey, 'status', w.status,
               'what_changed', w.what_changed, 'build', w.build,
               'check_line', w.check_line, 'verified_at', w.verified_at,
               'updated_at', w.updated_at))
      from app_feedback_work w
      where w.topic in (
        select distinct f2.topic from app_feedback f2
        where lower(btrim(f2.who)) = any(v_names)
      )
    ), '[]'::jsonb)
  ) into v_out;

  return v_out;
end $function$;
