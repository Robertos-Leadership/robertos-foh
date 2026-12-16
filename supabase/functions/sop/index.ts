// sop — FOH "How we work": the SOPs and policies, read and signed (10 Nov 2026).
// A sign-off = the person opened the document and stayed long enough for its length (server clock), answered its
// two questions right, and typed their Employee ID again. Each position has its own list, rolled out week by week.
// The answer key never reaches a phone. Questions are draft until a manager checks them; until then nobody can sign.
//   me | doc | sign                         staff, by Employee ID (foh_staff, active)
//   me | doc | check | qsave | board | again | again_undo   checker: Management-section Employee ID, a manager's app login, or a master code
//   seed                                    the SOP pack import (first fill of an empty library, then Admin app login only)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
type Row = Record<string, any>;
const sb = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
type DB = ReturnType<typeof sb>;

// ---- who is asking ----------------------------------------------------------------------------------------------
const same = (a: unknown, raw: string) => {
  const s = String(a ?? "").trim(); if (!s) return false; if (s === raw) return true;
  const x = parseInt(s, 10), y = parseInt(raw, 10); return !isNaN(x) && !isNaN(y) && x === y;
};
async function fohStaff(db: DB, raw: string): Promise<Row | null> {
  raw = String(raw ?? "").trim(); if (!raw) return null;
  const f = await db.from("foh_staff").select("id,name,emp_id,role,section,end_date").eq("active", true);
  const hit = (f.data || []).find((s: Row) => same(s.emp_id, raw) && !s.end_date);
  return hit ? { sid: String(hit.id), name: String(hit.name), emp: String(hit.emp_id), role: String(hit.role ?? ""), section: String(hit.section ?? "") } : null;
}
// 1212 and the personal master codes open every module with full rights (Francesco's standing rule).
async function masterName(db: DB, raw: unknown): Promise<string | null> {
  const c = String(raw ?? "").trim(); if (!c) return null;
  if (c === "1212") return "Admin";
  try { const r = await db.rpc("foh_master_check", { p_code: c }); return r && typeof r.data === "string" && r.data ? r.data : null; } catch (_e) { return null; }
}
async function appUser(db: DB, jwt: unknown): Promise<Row | null> {
  const t = String(jwt ?? "").trim(); if (t.length < 20) return null;
  const u = await db.auth.getUser(t);
  const email = String(u.data?.user?.email ?? "").trim().toLowerCase(); if (!email) return null;
  const r = await db.from("app_users").select("name,title,is_admin").eq("email", email).limit(1);
  const row = (r.data && r.data[0]) as Row | undefined; if (!row) return null;
  const title = String(row.title ?? "");
  return { name: String(row.name || email), title, admin: !!row.is_admin, manager: !!row.is_admin || /manager/i.test(title) };
}

// ---- position → list (sop_map.grp), from the staff list's section and job title ----------------------------------
export function grpOf(section: string, role: string): string | null {
  const s = section.toLowerCase(), r = role.toLowerCase();
  if (/management/.test(s)) return "manager";
  if (/hostess|reception/.test(s)) return "host";
  if (/head waiter/.test(s) || /supervisor/.test(r) && /restaurant/.test(s)) return "service_lead";
  if (/waiter|waitress|restaurant/.test(s)) return "service";
  if (/runner/.test(s)) return "runner";
  if (/bar/.test(s)) {
    if (/sommelier/.test(r)) return "sommelier";
    if (/barista|barback/.test(r)) return "barista";
    if (/supervisor/.test(r)) return "bar_lead";
    return "bar";
  }
  if (/cashier/.test(s)) return "cashier";
  if (/security/.test(s)) return "security";
  return null;   // housekeeping and anyone else: nothing required, they can still read
}
export const GRP_NAME: Record<string, string> = {
  host: "Hostess and reservations", service: "Dining room", service_lead: "Head waiters and supervisors", runner: "Runners",
  bar: "Bar", bar_lead: "Bar supervisor", sommelier: "Sommeliers", barista: "Baristas and barbacks", cashier: "Cashiers",
  security: "Security", manager: "Managers",
};

// ---- discounts and comps: supervisors, managers and cashiers only (everyone else does not see them in the library)
export const RESTRICTED = ["RBT-RST-POL-005", "RBT-LNG-POL-007"];
const SEES_RESTRICTED = ["manager", "service_lead", "bar_lead", "cashier"];

// ---- the reading clock: long enough for the text, never silly -------------------------------------------------------
export const minReadMs = (words: number) => Math.min(120000, Math.max(15000, Math.round(words * 120)));

// ---- Dubai dates and the weekly roll-out ----------------------------------------------------------------------------
const dubaiToday = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 10);
const addDays = (ymd: string, n: number) => { const d = new Date(ymd + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); };
// `re` = signed, but a manager asked for this one page again: it does not close the week again, open it late or put anyone behind
export function weeksOf(start: string, today: string, rows: { week: number; done: boolean; re?: boolean }[]) {
  const n = rows.reduce((m, r) => Math.max(m, r.week), 0);
  const out: Row[] = []; let prevDone: boolean = true;
  for (let w = 1; w <= n; w++) {
    const mine = rows.filter((r) => r.week === w);
    const opens = addDays(start, 7 * (w - 1)), due = addDays(start, 7 * w - 1);
    const open: boolean = today >= opens || prevDone;              // a week opens on its date, or early once the one before is done
    const done = mine.filter((r) => r.done).length, re = mine.filter((r) => !r.done && r.re).length;
    out.push({ n: w, opens, due, open, done, re, total: mine.length, late: open && today > due && done + re < mine.length });
    prevDone = prevDone && done + re === mine.length && open;
  }
  return out;
}

// ---- start again (14 Dec 2026, Alessandro): a manager asks everyone, a position or chosen people to read everything again,
// to take the SOPs test again, or both. Nothing is deleted.
// Reading: a key (a position, or "p:" + the staff row id) gets a `from` moment; only a signature after it counts, and the
// weeks start again that day. Kept in sop_settings key `rounds`:
//   { groups: { key: { from, start, by } }, log: [{ at, by, grps: keys, names, prev, read, test, tries: ids, undone_at? }] }.
// Chosen pages only (14 Dec 2026, Alessandro): the same, for the pages a manager picks. They are kept beside the groups, as
//   pages: { key: { code: { from, by } } }, and the log line has `pages` (codes) and `prev_pages`. The weeks and the test stay.
// Test: finished tries move from topic "sops" to "sops_old" in learn_attempts, and the round keeps their ids. Every reader
// of the test asks for topic "sops", so Learning and the monthly score see a person who has not taken it; Undo moves
// exactly those tries back. learn_attempts.topic must exist in learn_topics; learning.html leaves "sops_old" off the list.
export type Round = { from: string; start: string; by: string };
export type PageRounds = Record<string, Record<string, { from: string; by: string }>>;
export type Rounds = { groups: Record<string, Round>; pages: PageRounds; log: Row[] };
export const asRounds = (v: any): Rounds => ({ groups: v && typeof v.groups === "object" && v.groups ? v.groups : {}, pages: v && typeof v.pages === "object" && v.pages ? v.pages : {}, log: v && Array.isArray(v.log) ? v.log : [] });
export const inRound = (r: { from: string } | null | undefined, signedAt: unknown) => !r || new Date(String(signedAt)).getTime() >= new Date(r.from).getTime();
export const lastRound = (r: Rounds): Row | null => r.log.filter((x) => !x.undone_at).pop() || null;
// the round that applies to one person: their position's or their own, whichever started later
export function roundOf(r: Rounds, grp: string | null, sid: unknown): Round | null {
  const a = grp ? r.groups[grp] : null, b = grp && sid ? r.groups["p:" + sid] : null;
  if (!a || !b) return a || b || null;
  return new Date(b.from).getTime() > new Date(a.from).getTime() ? b : a;
}
// the same for one page a manager asked for again, by its code
export function pageRoundOf(r: Rounds, grp: string | null, sid: unknown, code: string): { from: string } | null {
  const a = grp ? (r.pages[grp] || {})[code] : null, b = grp && sid ? (r.pages["p:" + sid] || {})[code] : null;
  if (!a || !b) return a || b || null;
  return new Date(b.from).getTime() > new Date(a.from).getTime() ? b : a;
}
export function startPages(r: Rounds, keys: string[], codes: string[], by: string, at: string, more: Row): Rounds {
  const pages = { ...r.pages }, prev: Row = {};
  keys.forEach((g) => { const was = pages[g] || {}; prev[g] = {}; pages[g] = { ...was }; codes.forEach((c) => { prev[g][c] = was[c] || null; pages[g][c] = { from: at, by }; }); });
  return { groups: r.groups, pages, log: [...r.log, { at, by, grps: keys, prev: {}, pages: codes, prev_pages: prev, read: true, test: false, ...more }] };
}
export function startRound(r: Rounds, keys: string[], by: string, at: string, start: string, more: Row = { read: true, test: false }): Rounds {
  const groups = { ...r.groups }, prev: Row = {};
  if (more.read) keys.forEach((g) => { prev[g] = groups[g] || null; groups[g] = { from: at, start, by }; });
  return { groups, pages: r.pages, log: [...r.log, { at, by, grps: keys, prev, ...more }] };
}
export function undoRound(r: Rounds, by: string, at: string): Rounds | null {
  const l = lastRound(r); if (!l) return null;
  const groups = { ...r.groups };
  Object.keys(l.prev || {}).forEach((g) => { const p = l.prev[g]; if (p) groups[g] = p; else delete groups[g]; });
  const pages = { ...r.pages };
  Object.keys(l.prev_pages || {}).forEach((g) => {
    const now = { ...(pages[g] || {}) }, was = l.prev_pages[g];
    Object.keys(was).forEach((c) => { if (was[c]) now[c] = was[c]; else delete now[c]; });
    if (Object.keys(now).length) pages[g] = now; else delete pages[g];
  });
  return { groups, pages, log: r.log.map((x) => (x === l ? { ...x, undone_at: at, undone_by: by } : x)) };
}

// every row of a table, oldest first: a plain select stops at 1,000 rows without saying so
async function allRows(db: DB, table: string, cols: string, by: string): Promise<Row[]> {
  const out: Row[] = [];
  for (let from = 0; from < 200000; from += 1000) {
    const r = await db.from(table).select(cols).order(by, { ascending: true }).range(from, from + 999);
    const d = (r.data || []) as Row[]; out.push(...d); if (d.length < 1000) break;
  }
  return out;
}

const shuffle =<T,>(a: T[]) => { const x = a.slice(); for (let i = x.length - 1; i > 0; i--) { const j = Math.floor(Math.random() * (i + 1)); [x[i], x[j]] = [x[j], x[i]]; } return x; };
const validQs = (qs: unknown) => Array.isArray(qs) && qs.length === 2 && qs.every((q: any) => Array.isArray(q) && typeof q[0] === "string" && q[0].trim() &&
  Array.isArray(q[1]) && q[1].length === 4 && q[1].every((o: any) => typeof o === "string" && o.trim()) && new Set(q[1].map((o: string) => o.trim())).size === 4 && typeof q[2] === "string");

// ---- the handler -----------------------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Row = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "body" }, 400); }
  const db = sb();
  const action = String(b.action ?? "");
  const emp = String(b.emp ?? "").trim();
  try {
    // ------------------------------------------------------------- the pack import (from the Managers' folder)
    if (action === "seed") {
      // the first import fills an empty library; every later one needs an Admin's own app login
      const old = await db.from("sop_docs").select("code,ver,q_status,questions");
      if ((old.data || []).length) { const ad = await appUser(db, b.jwt); if (!ad || !ad.admin) return json({ ok: false, error: "not_admin" }, 403); }
      const docs: Row[] = Array.isArray(b.docs) ? b.docs : [];
      const byCode: Record<string, Row> = {}; (old.data || []).forEach((r: Row) => (byCode[r.code] = r));
      let added = 0, changed = 0, kept = 0;
      for (const d of docs) {
        if (!d.code || !d.title || !Array.isArray(d.blocks) || !validQs(d.questions)) return json({ ok: false, error: "bad_doc", code: d.code }, 400);
        const prev = byCode[d.code];
        if (prev && prev.ver === d.ver) { kept++; continue; }
        const row: Row = { code: d.code, title: d.title, folder: d.folder, ver: d.ver, blocks: d.blocks, words: d.words | 0, updated_at: new Date().toISOString() };
        if (!prev) { row.questions = d.questions; added++; } else changed++;   // a checked question set is never overwritten by an import
        const up = await db.from("sop_docs").upsert(row, { onConflict: "code" });
        if (up.error) return json({ ok: false, error: up.error.message, code: d.code }, 500);
      }
      const map: Row[] = Array.isArray(b.map) ? b.map : [];
      if (map.length) { const m = await db.from("sop_map").upsert(map, { onConflict: "grp,code", ignoreDuplicates: true }); if (m.error) return json({ ok: false, error: m.error.message }, 500); }
      if (b.start) await db.from("sop_settings").upsert({ key: "start_date", val: b.start, by: "seed" }, { onConflict: "key", ignoreDuplicates: true });
      return json({ ok: true, added, changed, kept, map: map.length });
    }

    const [st, au, mn] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt), emp ? masterName(db, emp) : Promise.resolve(null)]);
    const checker = (st && /management/i.test(st.section) ? st.name : null) || (au && au.manager ? au.name : null) || (!st && mn ? mn : null);
    if (!st && !checker) return json({ ok: false, error: "no_emp" });

    const docsQ = await db.from("sop_docs").select("code,title,folder,ver,words,q_status,checked_by,checked_at").eq("active", true).order("code");
    const myGrp = st ? grpOf(st.section, st.role) : null;
    const seesAll = !!checker || (!!myGrp && SEES_RESTRICTED.includes(myGrp));
    const DOCS: Row[] = (docsQ.data || []).filter((d: Row) => seesAll || !RESTRICTED.includes(d.code));
    const docOf = (c: unknown) => DOCS.find((d) => d.code === String(c ?? ""));
    const setQ = await db.from("sop_settings").select("key,val").in("key", ["start_date", "not_required", "rounds"]);
    const setOf = (k: string) => { const r = (setQ.data || []).find((x: Row) => x.key === k); return r ? r.val : null; };
    const START = String(setOf("start_date") || dubaiToday());
    // people the SOPs are not asked of (25 Nov 2026): on the staff list for the rota, but with no list of their own and
    // not on the managers' board. sop_settings key not_required = a list of Employee IDs. They can still read everything.
    const skipRaw = setOf("not_required");
    const SKIP: string[] = Array.isArray(skipRaw) ? skipRaw.map((x: unknown) => String(x ?? "").trim()).filter(Boolean) : [];
    const grpFor = (empId: unknown, section: string, role: string) => SKIP.some((x) => same(empId, x)) ? null : grpOf(section, role);
    const today = dubaiToday();
    const ROUNDS = asRounds(setOf("rounds"));
    const saveRounds = async (v: Rounds) => !(await db.from("sop_settings").upsert({ key: "rounds", val: v, by: checker, at: new Date().toISOString() }, { onConflict: "key" })).error;

    // the SOPs test lives in Learning: its finished tries, and setting them aside (a test someone has open is left alone)
    const sopTries = async (): Promise<Row[]> => {
      const out: Row[] = [];
      for (let from = 0; from < 200000; from += 1000) {
        const r = await db.from("learn_attempts").select("id,emp_id,passed").eq("topic", "sops").not("finished_at", "is", null).order("id").range(from, from + 999);
        if (r.error) throw r.error;
        out.push(...((r.data || []) as Row[])); if ((r.data || []).length < 1000) break;
      }
      return out;
    };
    const moveTries = async (ids: string[], to: string) => {
      for (let i = 0; i < ids.length; i += 100) { const r = await db.from("learn_attempts").update({ topic: to }).in("id", ids.slice(i, i + 100)); if (r.error) return false; }
      return true;
    };
    const oldTopic = async () => !(await db.from("learn_topics").upsert({ key: "sops_old", name: "Service SOPs: earlier results", position: 99, built: false, checker_re: "restaurant manager", status: "draft" }, { onConflict: "key", ignoreDuplicates: true })).error;

    // what one person must read, and where they are with it
    async function listFor(person: Row) {
      const grp = grpFor(person.emp, person.section, person.role), rnd = roundOf(ROUNDS, grp, person.sid);
      const [mp, sg] = await Promise.all([
        grp ? db.from("sop_map").select("code,week").eq("grp", grp) : Promise.resolve({ data: [] as Row[] }),
        db.from("sop_signs").select("code,ver,signed_at").eq("emp_id", person.emp).order("signed_at", { ascending: false }),
      ]);
      const signs: Record<string, Row> = {}; (sg.data || []).forEach((s: Row) => { if (!signs[s.code]) signs[s.code] = s; });
      const tasks = (mp.data || []).filter((m: Row) => docOf(m.code)).map((m: Row) => {
        const d = docOf(m.code)!, s = signs[m.code];
        const now = !!s && inRound(rnd, s.signed_at), page = !s || inRound(pageRoundOf(ROUNDS, grp, person.sid, m.code), s.signed_at);
        const state = !s ? "todo" : s.ver === d.ver && now && page ? "done" : "again";
        return { code: m.code, week: m.week, state, why: state !== "again" ? null : s.ver !== d.ver ? "changed" : now ? "page" : "round", signed_at: s ? s.signed_at : null };
      });
      const weeks = weeksOf(rnd ? rnd.start : START, today, tasks.map((t: Row) => ({ week: t.week, done: t.state === "done", re: t.why === "page" })));
      const extra = Object.keys(signs).filter((c) => !tasks.some((t: Row) => t.code === c)).map((c) => {
        const d = docOf(c); return d ? { code: c, state: signs[c].ver === d.ver ? "done" : "again", signed_at: signs[c].signed_at } : null;
      }).filter(Boolean);
      return { grp, grp_name: grp ? GRP_NAME[grp] : null, tasks, weeks, extra, round: rnd ? { from: rnd.from } : null };
    }

    // ------------------------------------------------------------- who am I, the library, my list
    if (action === "me") {
      const out: Row = {
        ok: true, name: st ? st.name : checker, staff: !!st, checker: !!checker, master: !st && !!mn && !au,
        start: START, today,
        docs: DOCS.map((d) => ({ code: d.code, title: d.title, folder: d.folder, words: d.words, ready: d.q_status === "checked", checked_by: d.checked_by })),
      };
      if (st) { out.role = st.role; Object.assign(out, await listFor(st)); }
      if (checker) out.to_check = DOCS.filter((d) => d.q_status !== "checked").length;
      return json(out);
    }

    // ------------------------------------------------------------- open a document (starts the reading clock)
    if (action === "doc") {
      const d0 = docOf(b.code); if (!d0) return json({ ok: false, error: "no_doc" });
      const full = await db.from("sop_docs").select("*").eq("code", d0.code).limit(1);
      const d = (full.data && full.data[0]) as Row;
      const out: Row = { ok: true, code: d.code, title: d.title, folder: d.folder, ver: d.ver, blocks: d.blocks, words: d.words, ready: d.q_status === "checked", checked_by: d.checked_by, checked_at: d.checked_at };
      if (st) {
        await db.from("sop_reads").upsert({ emp_id: st.emp, code: d.code, opened_at: new Date().toISOString() }, { onConflict: "emp_id,code" });
        out.min_read_ms = minReadMs(d.words);
        const s = await db.from("sop_signs").select("ver,signed_at").eq("emp_id", st.emp).eq("code", d.code).order("signed_at", { ascending: false }).limit(1);
        const last = s.data && s.data[0];
        // a page on this person's own list, signed before they were asked to read again, has to be signed again
        const g = grpFor(st.emp, st.section, st.role), rnd = roundOf(ROUNDS, g, st.sid);
        let old = !!last && !(inRound(rnd, last.signed_at) && inRound(pageRoundOf(ROUNDS, g, st.sid, d.code), last.signed_at));
        if (old) { const on = await db.from("sop_map").select("code").eq("grp", g!).eq("code", d.code).limit(1); old = !!(on.data && on.data[0]); }
        out.signed = last ? { at: last.signed_at, current: last.ver === d.ver && !old, round: last.ver === d.ver && old } : null;
        // the two questions, options shuffled, no answer and no hint
        if (out.ready) out.questions = (d.questions as Row[]).map((q) => ({ q: q[0], opts: shuffle(q[1]) }));
      }
      if (checker) out.key = (d.questions as Row[]).map((q) => ({ q: q[0], right: q[1][0], wrong: q[1].slice(1), why: q[2] }));
      return json(out);
    }

    // ------------------------------------------------------------- search the full text of every page this person may see
    if (action === "find") {
      const words = String(b.q ?? "").toLowerCase().split(/\s+/).filter((w) => w.length > 1).slice(0, 6);
      if (!words.length) return json({ ok: true, hits: [] });
      const all = await db.from("sop_docs").select("code,blocks").eq("active", true);
      const hits: Row[] = [];
      for (const r of all.data || []) {
        if (!docOf(r.code)) continue;
        const text = (r.blocks as Row[]).map((x) => x.h ?? x.p ?? (x.row || []).join(" — ")).join("  ").replace(/\s+/g, " ");
        const low = text.toLowerCase(); const t = docOf(r.code)!.title.toLowerCase();
        if (!words.every((w) => low.includes(w) || t.includes(w))) continue;
        const at = Math.max(0, low.indexOf(words[0]));
        const from = Math.max(0, at - 50);
        hits.push({ code: r.code, snip: (from ? "…" : "") + text.slice(from, from + 150).trim() + "…", inTitle: words.every((w) => t.includes(w)) });
      }
      hits.sort((x, y) => Number(y.inTitle) - Number(x.inTitle));
      return json({ ok: true, hits: hits.slice(0, 25) });
    }

    // ------------------------------------------------------------- sign: both answers right, read long enough, ID typed again
    if (action === "sign") {
      if (!st) return json({ ok: false, error: "staff_only" });
      if (!same(st.emp, String(b.idn ?? "").trim())) return json({ ok: false, error: "id_mismatch" });
      const full = await db.from("sop_docs").select("*").eq("code", String(b.code ?? "")).limit(1);
      const d = full.data && full.data[0] as Row; if (!d) return json({ ok: false, error: "no_doc" });
      if (d.q_status !== "checked") return json({ ok: false, error: "not_ready" });
      if (String(b.ver ?? "") !== d.ver) return json({ ok: false, error: "changed" });
      const rd = await db.from("sop_reads").select("opened_at").eq("emp_id", st.emp).eq("code", d.code).limit(1);
      const opened = rd.data && rd.data[0] ? new Date(rd.data[0].opened_at).getTime() : 0;
      const readMs = opened ? Date.now() - opened : 0, need = minReadMs(d.words);
      if (!opened || readMs < need) return json({ ok: false, error: "too_fast", wait_ms: Math.max(0, need - readMs) });
      const ans: unknown[] = Array.isArray(b.answers) ? b.answers : [];
      const qs = d.questions as Row[];
      const right = qs.map((q, i) => String(ans[i] ?? "").trim() === String(q[1][0]).trim());
      const allRight = right.every(Boolean);
      // each try keeps what was picked and which question it missed (16 Nov 2026), for the managers' report
      await db.from("sop_tries").insert({ emp_id: st.emp, code: d.code, ok: allRight, picks: qs.map((_q, i) => String(ans[i] ?? "").trim().slice(0, 300)), oks: right });
      if (!allRight) return json({ ok: false, error: "wrong", right, why: qs.map((q, i) => (right[i] ? null : q[2])) });
      const tr = await db.from("sop_tries").select("id", { count: "exact", head: true }).eq("emp_id", st.emp).eq("code", d.code).gte("at", new Date(opened).toISOString());
      const ins = await db.from("sop_signs").insert({ emp_id: st.emp, name: st.name, role: st.role, code: d.code, ver: d.ver, read_ms: readMs, tries: tr.count || 1 }).select("signed_at");
      if (ins.error) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true, signed_at: ins.data && ins.data[0] && ins.data[0].signed_at });
    }

    // ------------------------------------------------------------- managers: check the questions, fix them, see the team
    if (!checker) return json({ ok: false, error: "not_checker" }, 403);

    if (action === "qsave") {
      const d = docOf(b.code); if (!d) return json({ ok: false, error: "no_doc" });
      const qs = (Array.isArray(b.questions) ? b.questions : []).map((q: Row) => [String(q.q ?? "").trim(), [String(q.right ?? "").trim(), ...(Array.isArray(q.wrong) ? q.wrong : []).map((w: unknown) => String(w ?? "").trim())], String(q.why ?? "").trim()]);
      if (!validQs(qs)) return json({ ok: false, error: "bad_questions" });
      // a changed question set must be checked again (by whoever saved it, if they tick it)
      const up = await db.from("sop_docs").update({ questions: qs, q_status: "draft", checked_by: null, checked_at: null }).eq("code", d.code).select("code");
      return json({ ok: !!(up.data && up.data[0]) });
    }
    if (action === "check" || action === "uncheck") {
      const d = docOf(b.code); if (!d) return json({ ok: false, error: "no_doc" });
      const v = action === "check" ? { q_status: "checked", checked_by: checker, checked_at: new Date().toISOString() } : { q_status: "draft", checked_by: null, checked_at: null };
      const up = await db.from("sop_docs").update(v).eq("code", d.code).select("code");
      return json({ ok: !!(up.data && up.data[0]) });
    }
    if (action === "board") {
      const [staff, signs, map, passed] = await Promise.all([
        db.from("foh_staff").select("id,name,emp_id,role,section,end_date,in_schedule").eq("active", true),
        allRows(db, "sop_signs", "emp_id,name,role,code,ver,signed_at", "signed_at"),
        db.from("sop_map").select("grp,code,week"),
        sopTries().catch(() => [] as Row[]),
      ]);
      const verOf: Record<string, string> = {}; DOCS.forEach((d) => (verOf[d.code] = d.ver));
      const last: Record<string, Row> = {};
      signs.forEach((s: Row) => { last[String(s.emp_id) + "|" + s.code] = s; });   // oldest first, so the newest wins
      const everyone = (staff.data || []).filter((p: Row) => !p.end_date && p.emp_id).map((p: Row) => {
        const grp = grpFor(p.emp_id, String(p.section ?? ""), String(p.role ?? "")); if (!grp) return null;
        const rnd = roundOf(ROUNDS, grp, p.id);
        const mine = (map.data || []).filter((m: Row) => m.grp === grp && verOf[m.code]);
        const rows = mine.map((m: Row) => { const s = last[String(p.emp_id) + "|" + m.code]; const ok = !!s && s.ver === verOf[m.code] && inRound(rnd, s.signed_at), done = ok && inRound(pageRoundOf(ROUNDS, grp, p.id, m.code), s.signed_at); return { code: m.code, week: m.week, done, re: ok && !done, again: !!s && !done }; });
        const weeks = weeksOf(rnd ? rnd.start : START, today, rows);
        const dueNow = weeks.filter((w) => w.open && today > w.due).reduce((n, w) => n + (w.total - w.done - w.re), 0);
        const lastAt = Object.keys(last).filter((k) => k.startsWith(String(p.emp_id) + "|")).map((k) => last[k].signed_at).sort().pop() || null;
        return { sid: String(p.id), on: rows.filter((r) => r.done).map((r) => r.code), has: rows.map((r) => r.code), test: passed.some((t) => t.passed && same(t.emp_id, String(p.emp_id))), name: p.name, role: p.role, emp: String(p.emp_id), grp, grp_name: GRP_NAME[grp], done: rows.filter((r) => r.done).length, again: rows.filter((r) => r.again).length, total: rows.length, behind: dueNow, last: lastAt, off: p.in_schedule === false };
      }).filter(Boolean) as Row[];
      const people = everyone.filter((p) => !p.off);
      // a try made before this person was asked to read a page again (their position's round, their own, or that page's)
      // no longer counts in the scores: only the new reading does (15 Dec 2026, Alessandro). Nothing is deleted.
      const rowOf: Record<string, Row> = {};
      (staff.data || []).filter((p: Row) => !p.end_date && p.emp_id).forEach((p: Row) => { const k = String(p.emp_id).trim(); if (!rowOf[k]) rowOf[k] = p; });
      const staffRow = (k: string) => rowOf[k] || (staff.data || []).find((p: Row) => !p.end_date && same(p.emp_id, k)) || null;
      const fromOf = (k: string, code: string) => {
        const p = staffRow(k); if (!p) return 0;
        const g = grpFor(p.emp_id, String(p.section ?? ""), String(p.role ?? "")); if (!g) return 0;
        const a = roundOf(ROUNDS, g, p.id), c = pageRoundOf(ROUNDS, g, p.id, code);
        return Math.max(a ? new Date(a.from).getTime() : 0, c ? new Date(c.from).getTime() : 0);
      };
      const T0 = await allRows(db, "sop_tries", "emp_id,code,ok,at,picks,oks", "at");
      const T = T0.filter((t: Row) => new Date(t.at).getTime() >= fromOf(String(t.emp_id).trim(), String(t.code)));
      const setAside = T0.filter((t: Row) => verOf[t.code]).length - T.filter((t: Row) => verOf[t.code]).length;
      const miss: Record<string, number> = {}; T.forEach((t: Row) => { if (!t.ok) miss[t.code] = (miss[t.code] || 0) + 1; });

      // ---- the team report (16 Nov 2026): hard pages counted by PEOPLE, who needs a word, sections, and which answer was picked
      // a fault in here must never take the sign-off board down with it, so it answers report: null instead
      let report: Row | null = null;
      try {
      const who: Record<string, Row> = {};
      (staff.data || []).forEach((p: Row) => { const k = String(p.emp_id ?? ""); if (k && !who[k]) who[k] = { name: String(p.name), role: String(p.role ?? ""), section: String(p.section ?? "") }; });
      signs.forEach((s: Row) => { const k = String(s.emp_id); if (!who[k]) who[k] = { name: String(s.name || "ID " + k), role: String(s.role ?? ""), section: "" }; });
      const person = (k: string) => who[k] || { name: "ID " + k, role: "", section: "" };
      const byPage: Record<string, Record<string, Row>> = {};
      // passed = signed after the last wrong answer, so a miss in a second reading is not hidden by the first signature
      const signedNow = (k: string, code: string) => { const s = last[k + "|" + code], bad = byPage[code]?.[k]?.badAt; return !!s && s.ver === verOf[code] && (!bad || new Date(s.signed_at).getTime() >= new Date(bad).getTime()); };
      const prev: Record<string, Row> = {};
      const picked: Record<string, Row[]> = {};
      let retries = 0, quick = 0, wrongAll = 0, tryAll = 0, recSince: string | null = null;
      for (const t of T) {
        if (!verOf[t.code]) continue;
        const k = String(t.emp_id); tryAll++; if (!t.ok) wrongAll++;
        const pg = byPage[t.code] || (byPage[t.code] = {});
        const e = pg[k] || (pg[k] = { wrong: 0, tries: 0, firstOk: !!t.ok });
        e.tries++; if (!t.ok) { e.wrong++; e.badAt = t.at; }
        const pk = k + "|" + t.code, p0 = prev[pk];
        if (p0 && !p0.ok) { retries++; if (new Date(t.at).getTime() - new Date(p0.at).getTime() < 20000) quick++; }
        prev[pk] = t;
        if (Array.isArray(t.picks) && Array.isArray(t.oks)) {
          if (!recSince) recSince = t.at;
          const qa = picked[t.code] || (picked[t.code] = [{ n: 0, wrong: 0, opts: {} }, { n: 0, wrong: 0, opts: {} }]);
          t.picks.slice(0, 2).forEach((a: unknown, i: number) => { const s = String(a ?? ""); qa[i].n++; if (!t.oks[i]) qa[i].wrong++; qa[i].opts[s] = (qa[i].opts[s] || 0) + 1; });
          // per person: which question they missed on this page, and what they picked
          if (!t.ok) { e.rec = (e.rec || 0) + 1; const mq = e.missed || (e.missed = [{}, {}]); t.picks.slice(0, 2).forEach((a: unknown, i: number) => { if (!t.oks[i]) { const s = String(a ?? ""); mq[i][s] = (mq[i][s] || 0) + 1; } }); }
        }
      }
      const pages = Object.keys(byPage).map((code) => {
        const pg = byPage[code], ks = Object.keys(pg);
        return { code, title: docOf(code)?.title, folder: docOf(code)?.folder, people: ks.length, not_first: ks.filter((k) => !pg[k].firstOk).length,
          wrong: ks.reduce((n, k) => n + pg[k].wrong, 0),
          who: ks.filter((k) => pg[k].wrong > 0).sort((a, b) => pg[b].wrong - pg[a].wrong).map((k) => ({ name: person(k).name, wrong: pg[k].wrong, signed: signedNow(k, code) })) };
      }).filter((p) => p.wrong > 0).sort((a, b) => b.not_first - a.not_first || b.wrong - a.wrong);
      const perEmp: Record<string, Row> = {};
      Object.keys(byPage).forEach((code) => Object.keys(byPage[code]).forEach((k) => {
        const e = byPage[code][k], o = perEmp[k] || (perEmp[k] = { ...person(k), pages: 0, miss: 0, wrong: 0, open: [] as string[], top: 0, top_title: "", list: [] as Row[] });
        o.pages++; o.wrong += e.wrong; if (e.wrong > 0) o.miss++;
        // where this person went wrong: one line per page (rec = wrong tries that kept the answers, from 16 Nov 2026)
        if (e.wrong > 0) o.list.push({ code, title: docOf(code)?.title, wrong: e.wrong, tries: e.tries, signed: signedNow(k, code), rec: e.rec || 0, missed: e.missed || null });
        if (e.wrong > 0 && !signedNow(k, code)) o.open.push(docOf(code)?.title);
        if (e.wrong > o.top) { o.top = e.wrong; o.top_title = docOf(code)?.title; }
      }));
      const sect: Record<string, Row> = {};
      Object.keys(perEmp).forEach((k) => { const s = perEmp[k].section || "Other"; const o = sect[s] || (sect[s] = { section: s, people: 0, tries: 0, wrong: 0 }); o.people++; });
      for (const t of T) { if (!verOf[t.code]) continue; const s = person(String(t.emp_id)).section || "Other"; if (sect[s]) { sect[s].tries++; if (!t.ok) sect[s].wrong++; } }
      let questions: Row[] = [];
      const qCodes = Object.keys(picked);
      const qText: Record<string, string[]> = {};
      if (qCodes.length) {
        const dq = await db.from("sop_docs").select("code,questions").in("code", qCodes);
        (dq.data || []).forEach((d: Row) => { qText[d.code] = (d.questions as Row[]).map((q) => String(q[0])); });
        questions = (dq.data || []).filter((d: Row) => docOf(d.code)).map((d: Row) => ({ code: d.code, title: docOf(d.code)?.title,
          qs: (d.questions as Row[]).map((q, i) => ({ q: q[0], right: q[1][0], n: picked[d.code][i].n, wrong: picked[d.code][i].wrong, opts: picked[d.code][i].opts })) }))
          .sort((a: Row, b: Row) => (b.qs[0].wrong + b.qs[1].wrong) - (a.qs[0].wrong + a.qs[1].wrong));
      }
      Object.keys(perEmp).forEach((k) => {
        perEmp[k].list.sort((a: Row, b: Row) => Number(a.signed) - Number(b.signed) || b.wrong - a.wrong);
        perEmp[k].list.forEach((it: Row) => {
          it.missed = it.missed ? (it.missed as Row[]).map((m, i) => ({ q: (qText[it.code] || [])[i] || "Question " + (i + 1), picks: m })).filter((m) => Object.keys(m.picks).length) : [];
          delete it.code;
        });
      });
      const started = new Set(Object.keys(perEmp)); signs.forEach((s: Row) => started.add(String(s.emp_id)));
      people.forEach((p) => { p.started = started.has(p.emp); });
      report = {
        from: T.length ? T[0].at : null, started: Object.keys(perEmp).length, signed: Object.keys(last).filter((k) => { const c = k.split("|")[1]; return last[k].ver === verOf[c]; }).length,
        tries: tryAll, wrong: wrongAll, retries, quick, pages,
        people: Object.keys(perEmp).map((k) => perEmp[k]).sort((a, b) => b.miss / b.pages - a.miss / a.pages || b.wrong - a.wrong),
        sections: Object.keys(sect).map((s) => sect[s]).filter((s) => s.tries > 0).sort((a, b) => b.wrong / b.tries - a.wrong / a.tries),
        questions, rec_since: recSince, set_aside: setAside,
      };
      } catch (e) { report = null; console.error("sop report", e); }
      // the positions and people for "Start again": everyone with a list, also active people who are not on the rota.
      // A person is named by their staff row, never by their Employee ID.
      // the pages to choose from, hardest first (people who did not pass first time); a person's signed pages (`on`) and
      // own list (`has`) are places in this list
      const hardOf: Record<string, Row> = {}; ((report && report.pages) || []).forEach((p: Row) => (hardOf[p.code] = p));
      const onList = new Set((map.data || []).map((m: Row) => m.code));
      const pick = DOCS.filter((d) => onList.has(d.code)).map((d) => ({ code: d.code, title: d.title, folder: d.folder, ready: d.q_status === "checked", bad: hardOf[d.code]?.not_first || 0, of: hardOf[d.code]?.people || 0 }))
        .sort((x, y) => y.bad - x.bad || String(x.title).localeCompare(String(y.title)));
      const at: Record<string, number> = {}; pick.forEach((d, i) => (at[d.code] = i));
      const groups = Object.keys(GRP_NAME).map((g) => { const ps = everyone.filter((p) => p.grp === g); return { grp: g, name: GRP_NAME[g], people: ps.map((p) => ({ key: "p:" + p.sid, name: p.name, signed: p.done, on: p.on.map((c: string) => at[c]), has: p.has.map((c: string) => at[c]), test: p.test })) }; }).filter((g) => g.people.length > 0);
      people.forEach((p) => { delete p.emp; delete p.off; delete p.sid; delete p.test; delete p.on; delete p.has; });
      const lr = lastRound(ROUNDS);
      return json({ ok: true, start: START, today, people, groups, pick, round: lr ? { pages: Array.isArray(lr.pages) ? lr.pages.map((c: string) => docOf(c)?.title || c) : null, at: lr.at, by: lr.by, read: lr.read !== false, test: !!lr.test, names: lr.names || (lr.grps as string[]).map((g) => GRP_NAME[g] || g) } : null, to_check: DOCS.filter((d) => d.q_status !== "checked").map((d) => d.code), hard: Object.keys(miss).sort((a, b) => miss[b] - miss[a]).slice(0, 8).map((c) => ({ code: c, title: docOf(c)?.title, wrong: miss[c] })), report });
    }
    // without the saved readings in hand, saving would wipe their log
    if (["again", "again_undo", "start"].includes(action) && setQ.error) return json({ ok: false, error: "save" });
    if (action === "again") {
      // `pages` = only these pages are read and signed again; the rest of the reading and the test are left as they are
      const some = Array.isArray(b.pages), codes: string[] = some ? [...new Set((b.pages as unknown[]).map(String))].filter((c) => docOf(c)) : [];
      if (some && !codes.length) return json({ ok: false, error: "no_page" });
      if (codes.some((c) => docOf(c)!.q_status !== "checked")) return json({ ok: false, error: "page_draft" });   // nobody could sign it
      const read = some || b.read !== false, test = !some && !!b.test;
      if (!read && !test) return json({ ok: false, error: "no_what" });
      const sf = await db.from("foh_staff").select("id,name,emp_id,role,section,end_date").eq("active", true);
      if (sf.error) return json({ ok: false, error: "save" });
      const all = (sf.data || []).filter((p: Row) => !p.end_date && p.emp_id).map((p: Row) => ({ key: "p:" + p.id, name: String(p.name), emp: String(p.emp_id), grp: grpFor(p.emp_id, String(p.section ?? ""), String(p.role ?? "")) })).filter((p) => p.grp);
      const keys = [...new Set((Array.isArray(b.grps) ? b.grps : []).map(String))].filter((k) => (GRP_NAME[k] && all.some((p) => p.grp === k)) || all.some((p) => p.key === k));
      if (!keys.length) return json({ ok: false, error: "no_grp" });
      const l = lastRound(ROUNDS);   // a double tap, or two managers at once, starts it once
      if (l && Date.now() - new Date(l.at).getTime() < 60000 && (l.read !== false) === read && !!l.test === test && [...(l.pages || [])].sort().join() === [...codes].sort().join() && keys.length === l.grps.length && keys.every((k) => l.grps.includes(k))) return json({ ok: true, at: l.at, same: true });
      const at = new Date().toISOString();
      const who = all.filter((p) => keys.includes(p.grp!) || keys.includes(p.key));
      const names = keys.map((k) => GRP_NAME[k] || all.find((p) => p.key === k)!.name);
      if (some) {
        const mp = await db.from("sop_map").select("grp,code").in("code", codes); if (mp.error) return json({ ok: false, error: "save" });
        const hit = who.filter((p) => (mp.data || []).some((m: Row) => m.grp === p.grp));
        if (!hit.length) return json({ ok: false, error: "page_nobody" });   // none of these people has the page on their list
        return json(await saveRounds(startPages(ROUNDS, keys, codes, String(checker), at, { names })) ? { ok: true, at, people: hit.length, pages: codes.length } : { ok: false, error: "save" });
      }
      const tries = test ? (await sopTries()).filter((t) => who.some((p) => same(t.emp_id, p.emp))).map((t) => String(t.id)) : [];
      if (tries.length && !(await oldTopic())) return json({ ok: false, error: "save" });
      // saved first, with the ids, so a stop half way can always be undone; if the tries cannot move, all of it goes back
      if (!(await saveRounds(startRound(ROUNDS, keys, String(checker), at, today, { names, read, test, tries })))) return json({ ok: false, error: "save" });
      if (!(await moveTries(tries, "sops_old"))) { await moveTries(tries, "sops"); await saveRounds(ROUNDS); return json({ ok: false, error: "save" }); }
      return json({ ok: true, at, people: who.length, tries: tries.length });
    }
    if (action === "again_undo") {
      const l = lastRound(ROUNDS);
      // only the one the manager was looking at: never a newer one started meanwhile
      if (!l || String(b.at ?? "") !== l.at) return json({ ok: false, error: "moved" });
      if (!(await moveTries(Array.isArray(l.tries) ? l.tries : [], "sops"))) return json({ ok: false, error: "save" });
      const ok = await saveRounds(undoRound(ROUNDS, String(checker), new Date().toISOString())!);
      return json(ok ? { ok } : { ok, error: "save" });
    }
    if (action === "start") {
      const v = String(b.start ?? ""); if (!/^\d{4}-\d{2}-\d{2}$/.test(v)) return json({ ok: false, error: "bad_date" });
      const up = await db.from("sop_settings").upsert({ key: "start_date", val: v, by: checker, at: new Date().toISOString() }, { onConflict: "key" });
      // positions on a second reading follow the new date too
      if (!up.error && Object.keys(ROUNDS.groups).length) { const g: Record<string, Round> = {}; Object.keys(ROUNDS.groups).forEach((k) => (g[k] = { ...ROUNDS.groups[k], start: v })); if (!(await saveRounds({ ...ROUNDS, groups: g }))) return json({ ok: false, error: "save" }); }
      return json({ ok: !up.error });
    }
    return json({ ok: false, error: "action" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error).message || e) }, 500);
  }
});
