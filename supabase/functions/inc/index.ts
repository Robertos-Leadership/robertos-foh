// inc — Staff incentives, server side (7 Dec 2026, Alessandro's "Tell us" 6b35af81).
// Reads what inc-sim stores every morning from Simphony (inc_sim_days / inc_sim_items / inc_sim_emp) and the rules in
// inc_rules; nothing about the rules is in this file. A day counts only once inc-sim has saved it (it saves a day only
// when every person adds up to Simphony's Net Sales). Amounts are net, before tax, AED.
//   who                         Employee ID, app login (jwt) or master code; only the five LEADS roles (see who())
//   board {from,to}             anyone signed in: the team board
//   me                          staff by Employee ID: their own numbers
//   mgr                         managers (app login) edit; master codes read
//   link | review | rule_save | approve     manager app login only
//   target_save | target_delete | target_copy  manager app login only: the month's sales targets (inc_targets)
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

const same = (a: unknown, raw: string) => {
  const s = String(a ?? "").trim(); if (!s) return false; if (s === raw) return true;
  const x = parseInt(s, 10), y = parseInt(raw, 10); return !isNaN(x) && !isNaN(y) && x === y;
};
const r2 = (n: number) => Math.round(n * 100) / 100;
const ISO = /^\d{4}-\d{2}-\d{2}$/;
function dubaiDay(d = new Date()): string { return new Date(d.getTime() + 4 * 3600e3).toISOString().slice(0, 10); }
function addDays(day: string, n: number): string { const d = new Date(day + "T00:00:00Z"); d.setUTCDate(d.getUTCDate() + n); return d.toISOString().slice(0, 10); }
function daysBetween(a: string, b: string): string[] { const o: string[] = []; for (let d = a; d <= b && o.length < 400; d = addDays(d, 1)) o.push(d); return o; }
const monthOf = (day: string) => day.slice(0, 7);
const monthEnd = (m: string) => addDays(addDays(m + "-01", 32).slice(0, 7) + "-01", -1);

// ---- who is asking --------------------------------------------------------------------------------------------
// Only five roles may open the section (Alessandro, 18 Dec 2026, inbox 695f1d6d): restaurant manager, assistant
// restaurant manager, lounge manager, general manager and reception manager. Everyone else is refused here, on the
// server, for every action. The app owner (is_admin) and the master codes still open it (Francesco's standing rule).
const LEADS = /^\s*(restaurant manager|(asst\.?|assistant) restaurant manager|lounge\b.*manager|gm|general manager|reception manager|head of reception)\s*$/i;
type Who = { name: string; role: string; emp: string; staff: boolean; manager: boolean; admin: boolean; master: boolean; edit: boolean; denied?: boolean };
async function who(db: DB, b: Row): Promise<Who | null> {
  const emp = String(b.emp ?? "").trim(), jwt = String(b.jwt ?? "").trim(), code = String(b.code ?? "").trim();
  if (jwt.length > 20) {
    const u = await db.auth.getUser(jwt);
    const email = String(u.data?.user?.email ?? "").trim().toLowerCase();
    if (email) {
      const r = await db.from("app_users").select("name,title,is_admin").eq("email", email).limit(1);
      const row = (r.data && r.data[0]) as Row | undefined;
      if (row) {
        const title = String(row.title ?? ""), admin = !!row.is_admin, manager = admin || LEADS.test(title);
        if (manager) return { name: String(row.name || email), role: title, emp: "", staff: false, manager, admin, master: false, edit: true };
      }
    }
  }
  if (emp) {
    const f = await db.from("foh_staff").select("name,emp_id,role").eq("active", true);
    const hit = (f.data || []).find((s: Row) => same(s.emp_id, emp));
    if (hit) return { name: String(hit.name), role: String(hit.role ?? ""), emp: String(hit.emp_id).trim(), staff: true, manager: false, admin: false, master: false, edit: false, denied: !LEADS.test(String(hit.role ?? "")) };
    // master codes open every module for viewing (Francesco's standing rule): 1212 and the personal codes in the database
    let m: string | null = emp === "1212" ? "Admin" : null;
    if (!m) { try { const r = await db.rpc("foh_master_check", { p_code: emp }); m = typeof r.data === "string" && r.data ? r.data : null; } catch (_e) { m = null; } }
    if (m) return { name: m, role: "Master code", emp: "", staff: false, manager: true, admin: false, master: true, edit: false };
  }
  if (code) return who(db, { emp: code });
  return null;
}

// ---- data -----------------------------------------------------------------------------------------------------
async function all(q: () => any): Promise<Row[]> {
  const out: Row[] = [];
  for (let off = 0; off < 200000; off += 1000) {
    const r = await q().range(off, off + 999);
    if (r.error) throw new Error(r.error.message);
    out.push(...(r.data || [])); if (!r.data || r.data.length < 1000) break;
  }
  return out;
}
async function cfg(db: DB, k: string): Promise<string> { const r = await db.from("inc_sim_cfg").select("val").eq("key", k).maybeSingle(); return String(r.data?.val ?? ""); }

async function readState(db: DB) {
  const start = (await cfg(db, "start_day")) || "2026-12-01";
  const days = await all(() => db.from("inc_sim_days").select("day,status,read_at,total_net,reconciled").order("day"));
  const ok = new Set(days.filter((d) => d.status === "read" || d.status === "ok").map((d) => String(d.day)));
  let upTo = ""; for (let d = start; ok.has(d); d = addDays(d, 1)) upTo = d;
  const last = await db.from("inc_sim_runs").select("ran_at,outcome").order("ran_at", { ascending: false }).limit(1);
  return { start, ok, upTo, checked: last.data?.[0]?.ran_at ?? null, outcome: last.data?.[0]?.outcome ?? null };
}

const people = async (db: DB) => {
  const e = await all(() => db.from("inc_sim_emp").select("sim_emp_id,sim_name,emp_id,not_ranked,linked_by"));
  const s = await all(() => db.from("foh_staff").select("name,emp_id,role,active"));
  // managers and supervisors are not in the programme (Alessandro, 8 Dec 2026); the Employee IDs in
  // inc_sim_cfg "ranked_anyway" stay in (Rida). A till name only drops out once it is linked to its person.
  const keep = new Set((await cfg(db, "ranked_anyway")).split(",").map((x) => x.trim().replace(/^0+/, "")).filter(Boolean));
  const byEmp = new Map<string, Row>(); for (const x of s) if (x.emp_id) byEmp.set(String(x.emp_id).trim(), x);
  const map = new Map<string, Row>();
  for (const x of e) {
    const st = x.emp_id ? byEmp.get(String(x.emp_id).trim()) : null;
    const role = String(st?.role ?? ""), kept = !!st && keep.has(String(st.emp_id).trim().replace(/^0+/, ""));
    const notRanked = !!x.not_ranked || /cashier/i.test(role) || (/manager|supervisor/i.test(role) && !kept);
    map.set(String(x.sim_emp_id), { ...x, name: clean(x.sim_name), staff: st || null, notRanked });
  }
  return { map, staff: s };
};
const INVISIBLE = new RegExp("[" + String.fromCharCode(0x2060, 0x200B, 0x200C, 0x200D, 0xFEFF) + "]", "g");
const clean = (s: unknown) => String(s ?? "").replace(INVISIBLE, "").trim();

const RULE_COLS = "id,name,kind,pays_aed,pays_text,min_qty,unit,families,items,majors,min_unit_net,ready,open_question,sort,active,replaces,updated_by,updated_at";
async function rules(db: DB, activeOnly = true) {
  let q = db.from("inc_rules").select(RULE_COLS).order("sort").order("name");
  if (activeOnly) q = q.eq("active", true);
  const r = await q; return (r.data || []) as Row[];
}
// how much one line adds to a rule: items, or grams when the rule counts grams
function grams(item: string): number { const m = String(item).match(/(\d+(?:\.\d+)?)\s*g?\s*$/i); return m ? Number(m[1]) : 1; }
function amount(rule: Row, it: Row): number { const q = Number(it.qty) || 0; return rule.unit === "g" ? q * grams(it.item) : q; }
function counts(rule: Row, it: Row): boolean {
  const fam = rule.families || [], items = rule.items || [], majors = rule.majors || [];
  if (fam.includes(it.family) || items.includes(it.item)) return true;
  if (majors.length && majors.includes(it.major) && rule.min_unit_net) {
    const q = Number(it.qty); return q > 0 && Number(it.net) / q >= Number(rule.min_unit_net);
  }
  return false;
}

// the numbers for one range: per POS person, per rule, plus net sales
async function tally(db: DB, from: string, to: string) {
  const items = await all(() => db.from("inc_sim_items").select("day,sim_emp_id,major,family,item,qty,net").gte("day", from).lte("day", to));
  const rs = await rules(db);
  const per = new Map<string, { net: number; r: Record<string, number> }>();
  for (const it of items) {
    const k = String(it.sim_emp_id); let p = per.get(k); if (!p) { p = { net: 0, r: {} }; per.set(k, p); }
    p.net += Number(it.net) || 0;
    for (const rule of rs) if (counts(rule, it)) p.r[rule.id] = (p.r[rule.id] || 0) + amount(rule, it);
  }
  return { rs, per };
}
// ---- monthly sales targets (inc_targets): a number per person for the month; reaching it scores 1 point ----------
const TARGET_COLS = "id,month,name,families,items,majors,min_unit_net,unit,target_qty,sort,updated_by,updated_at";
const MONTH_RE = /^[0-9]{4}-[0-9]{2}$/;
const prevMonth = (m: string) => addDays(m + "-01", -1).slice(0, 7);
const nextMonth = (m: string) => addDays(monthEnd(m), 1).slice(0, 7);
async function targetsOf(db: DB, month: string) {
  const r = await db.from("inc_targets").select(TARGET_COLS).eq("month", month).order("sort").order("name");
  if (r.error) throw new Error(r.error.message);
  return (r.data || []) as Row[];
}
async function targetTally(db: DB, month: string, start: string) {
  const ts = await targetsOf(db, month);
  const from = month + "-01" < start ? start : month + "-01", end = monthEnd(month), to = end < dubaiDay() ? end : dubaiDay();
  const per = new Map<string, Record<string, number>>();
  if (ts.length && from <= to) {
    const items = await all(() => db.from("inc_sim_items").select("sim_emp_id,major,family,item,qty,net").gte("day", from).lte("day", to));
    for (const it of items) for (const t of ts) if (counts(t, it)) {
      const k = String(it.sim_emp_id), p = per.get(k) || {}; p[t.id] = (p[t.id] || 0) + amount(t, it); per.set(k, p);
    }
  }
  return { ts, per };
}
function targetLine(t: Row): string {
  const pos = ((t.families || []) as string[]).map((f) => f + " group").concat(t.items || []);
  if ((t.majors || []).length && t.min_unit_net) pos.push(t.majors[0] + " at AED " + Number(t.min_unit_net).toLocaleString("en-US") + "+");
  return pos.length > 3 ? pos.slice(0, 3).join(", ") + " + " + (pos.length - 3) + " more" : pos.join(", ");
}

function ruleLine(r: Row): string {
  if (r.kind === "reach") return "Everyone who reaches " + r.min_qty + (r.unit ? " " + r.unit : "") + " in the month" + ((r.families || []).length ? " · " + r.families.join(", ") : "");
  if (r.kind === "each" && !r.min_unit_net && (r.families || []).length) return "Per one sold · " + r.families.join(", ");
  if (r.kind === "each") return r.min_unit_net ? "Per bottle at AED " + Number(r.min_unit_net).toLocaleString("en-US") + " or more" : "Per " + (r.unit === "g" ? "gram" : "item") + " sold";
  if (r.min_qty) return (r.unit === "g" ? "Most grams" : "Most sold") + " · at least " + r.min_qty + (r.unit ? " " + r.unit : "");
  const f = (r.families || []) as string[], n = (r.items || []).length;
  return f.length || n ? "Most sold · " + f.join(", ") + (n ? (f.length ? " + " : "") + n + (n === 1 ? " dish" : " dishes") : "") : "Most sold";
}
// a reward is only money once its rule is ready; until then the board shows who leads but pays nobody
function earned(r: Row, rows: { sim: string; n: number }[]): Map<string, number> {
  const pay = new Map<string, number>(); if (!r.ready || r.pays_aed == null) return pay;
  if (r.kind === "each") { for (const x of rows) if (x.n > 0) pay.set(x.sim, Number(r.pays_aed) * x.n); return pay; }
  if (r.kind === "reach") { for (const x of rows) if (r.min_qty != null && x.n >= Number(r.min_qty)) pay.set(x.sim, Number(r.pays_aed)); return pay; }
  const top = rows[0]; if (!top || top.n <= 0) return pay;
  if (rows[1] && rows[1].n === top.n) return pay;                 // a tie pays nobody until a manager decides
  if (r.min_qty != null && top.n < Number(r.min_qty)) return pay;
  pay.set(top.sim, Number(r.pays_aed)); return pay;
}
// every rule's pay for a range; a rule with "replaces" takes the place of that rule for the people who earn it
// (Alessandro, 8 Dec 2026: 100 g of caviar in the month pays AED 100 instead of AED 50 per tin)
function payAll(rs: Row[], per: Map<string, Row>, map: Map<string, Row>): Map<string, Map<string, number>> {
  const out = new Map<string, Map<string, number>>();
  for (const r of rs) out.set(r.id, earned(r, ranked(r, per, map)));
  for (const r of rs) if (r.replaces && out.has(r.replaces)) { const gone = out.get(r.replaces)!; for (const s of out.get(r.id)!.keys()) gone.delete(s); }
  return out;
}
function ranked(rule: Row, per: Map<string, Row>, map: Map<string, Row>) {
  const rows: { sim: string; n: number }[] = [];
  for (const [sim, p] of per) { const n = p.r[rule.id] || 0; const who = map.get(sim); if (n > 0 && who && !who.notRanked) rows.push({ sim, n }); }
  rows.sort((a, b) => b.n - a.n); return rows;
}
// whole: the range is the month so far. A week or a day only shows who leads; the reward goes by the whole month.
function statusOf(r: Row, rows: { sim: string; n: number }[], map: Map<string, Row>, whole = true, paidCount?: number): { text: string; kind: string } {
  if (!r.ready) return { text: r.open_question ? (String(r.open_question).match(/^[^:;?]*\??/) || [""])[0].trim() || "To be agreed" : "To be agreed", kind: "agree" };
  const top = rows[0], nm = (s: string) => first(map.get(s)?.name);
  if (!top) return { text: "Nothing sold yet", kind: "wait" };
  if (r.kind === "each") { const k = paidCount ?? rows.length; return { text: k + (k === 1 ? " person earns" : " people earn") + (whole ? " so far" : " in these dates"), kind: "ok" }; }
  if (r.kind === "reach") {
    const got = rows.filter((x) => r.min_qty != null && x.n >= Number(r.min_qty)).length;
    if (!whole) return { text: "Counted over the whole month", kind: "wait" };
    if (got) return { text: got + (got === 1 ? " person has" : " people have") + " reached " + r.min_qty + (r.unit ? " " + r.unit : ""), kind: "ok" };
    return { text: nm(top.sim) + " is closest · " + fmtN(Number(r.min_qty) - top.n, r.unit) + " to go", kind: "wait" };
  }
  if (!whole) return { text: nm(top.sim) + " leads these dates · the reward goes by the whole month", kind: "wait" };
  if (rows[1] && rows[1].n === top.n) return { text: "Tie at the top: " + nm(top.sim) + " and " + nm(rows[1].sim), kind: "wait" };
  if (r.min_qty != null && top.n < Number(r.min_qty)) {
    const gap = r2(Number(r.min_qty) - top.n);
    return { text: top.n === 0 ? "No one yet" : "Leader needs " + gap + (r.unit ? " " + r.unit : "") + " more", kind: "wait" };
  }
  return { text: nm(top.sim) + " qualifies · leading", kind: "ok" };
}
const first = (s: unknown) => String(s ?? "").split(" ")[0];
const fmtN = (n: number, unit: string) => (Math.round(n * 100) / 100).toLocaleString("en-US") + (unit ? " " + unit : "");

// the monthly score's sales part: this month's targets, how many people reached each, who has the most
async function scoreOf(db: DB, start: string, map: Map<string, Row>, sopsPassed: number, sopsRequired: number) {
  const month = dubaiDay().slice(0, 7), { ts, per } = await targetTally(db, month, start);
  const ranked = (sim: string) => { const w = map.get(sim); return !!w && !w.notRanked; };
  const targets = ts.map((t) => {
    const rows = [...per.entries()].filter(([s, p]) => ranked(s) && (p[t.id] || 0) > 0).map(([s, p]) => ({ s, n: p[t.id] })).sort((a, b) => b.n - a.n);
    return { id: t.id, name: t.name, target: fmtN(Number(t.target_qty), t.unit), buttons: targetLine(t), reached: rows.filter((x) => x.n >= Number(t.target_qty)).length,
      top: rows.slice(0, 3).map((x) => ({ who: map.get(x.s)?.name, n: fmtN(x.n, t.unit), done: x.n >= Number(t.target_qty) })) };
  });
  const people = [...per.entries()].filter(([s]) => ranked(s)).map(([s, p]) => ({ who: map.get(s)!.name, hit: ts.filter((t) => (p[t.id] || 0) >= Number(t.target_qty)).length }))
    .filter((x) => x.hit > 0).sort((a, b) => b.hit - a.hit || a.who.localeCompare(b.who));
  return { month, targets_set: ts.length, targets, people, sops_passed: sopsPassed, sops_required: sopsRequired };
}

// ---- reviews: Google, 4 or 5 stars, naming a team member by first name --------------------------------------------
// The restaurant's own name is "Roberto's", so the two Roberts on the team are matched only as a person
// (Francesco, 15 Dec 2026): "Robert" on its own but never "Robert's"; "Roberto" only after a title or job,
// such as "Mr Roberto" or "barista Roberto". In every Google review so far guests write "Robert" for the person.
const SKIP_NAMES = /^(amin|stefanos|olga|yousef|james|j\.k\.)$/i;
const APOS = "['" + String.fromCharCode(0x2019) + "]";
const TITLE = "(?:mr|mister|sir|staff|waiter|server|barista|bartender|sommelier|host|captain|manager)";
function nameRe(f: string): RegExp {
  if (/^robert$/i.test(f)) return new RegExp("\\brobert\\b(?!\\s*" + APOS + "s)", "i");
  if (/^roberto$/i.test(f)) return new RegExp("\\b" + TITLE + "\\.?\\s+roberto\\b(?!\\s*" + APOS + "s)", "i");
  return new RegExp("\\b" + f + "\\b", "i");
}
function nameKeys(staff: Row[]) {
  const out: { emp: string; name: string; re: RegExp }[] = [];
  for (const s of staff) {
    if (!s.active || !s.emp_id) continue;
    const f = String(s.name).split(" ")[0].replace(/[^A-Za-z]/g, "");
    if (f.length < 3 || SKIP_NAMES.test(f) || /chairman|ceo|consultant/i.test(String(s.role ?? ""))) continue;
    out.push({ emp: String(s.emp_id).trim(), name: String(s.name), re: nameRe(f) });
  }
  return out;
}
async function reviewHits(db: DB, staff: Row[], fromIso: string, toIso: string) {
  const rv = await all(() => db.from("google_reviews_seen").select("review_key,rating,review_text,author,publish_time")
    .eq("venue_key", "robertos").gte("rating", 4).gte("publish_time", fromIso).lt("publish_time", toIso).order("publish_time", { ascending: false }));
  const ok = await all(() => db.from("inc_review_ok").select("review_key,emp_id,ok,decided_by,decided_at"));
  const dec = new Map<string, Row>(); for (const x of ok) dec.set(x.review_key + "|" + x.emp_id, x);
  const keys = nameKeys(staff), hits: Row[] = [];
  for (const r of rv) for (const k of keys) if (k.re.test(String(r.review_text ?? ""))) {
    const d = dec.get(r.review_key + "|" + k.emp);
    hits.push({ review_key: r.review_key, emp: k.emp, name: k.name, rating: Number(r.rating), author: r.author, at: r.publish_time,
      text: String(r.review_text ?? ""), state: d ? (d.ok ? "confirmed" : "not_them") : "waiting" });
  }
  return hits;
}
const startIso = (day: string) => new Date(day + "T00:00:00+04:00").toISOString();

// ---- the range a filter means ---------------------------------------------------------------------------------
function range(b: Row, upTo: string, start: string) {
  const today = dubaiDay(); let from = String(b.from ?? ""), to = String(b.to ?? "");
  const p = String(b.period ?? "month");
  if (p === "today") { from = to = today; }
  else if (p === "week") { const d = new Date(today + "T00:00:00Z"); const dow = (d.getUTCDay() + 6) % 7; from = addDays(today, -dow); to = today; }
  else if (p === "custom" && ISO.test(from) && ISO.test(to)) { if (from > to) [from, to] = [to, from]; }
  else { from = today.slice(0, 8) + "01"; to = today; }
  if (from < start) from = start;
  return { from, to, period: p };
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Row = {}; try { b = await req.json(); } catch (_e) { return json({ ok: false, error: "bad_request" }, 400); }
  const db = sb(); const action = String(b.action ?? "");
  try {
    const me = await who(db, b);
    if (!me) return json({ ok: false, error: "no_emp" });
    if (me.denied) return json({ ok: false, error: "leads_only" });
    if (action === "who") {
      let linked = false;
      if (me.staff) { const l = await db.from("inc_sim_emp").select("sim_emp_id").eq("emp_id", me.emp).limit(1); linked = !!(l.data && l.data.length); }
      return json({ ok: true, name: me.name, role: me.role, staff: me.staff, manager: me.manager, admin: me.admin, master: me.master, edit: me.edit, linked });
    }

    const st = await readState(db);
    const { map, staff } = await people(db);

    if (action === "board") {
      const g = range(b, st.upTo, st.start);
      const span = daysBetween(g.from, g.to), read = span.filter((d) => st.ok.has(d));
      const { rs, per } = await tally(db, g.from, g.to);
      const paid = payAll(rs, per, map);
      const cards = rs.map((r) => {
        const rows = ranked(r, per, map), s = statusOf(r, rows, map, g.period === "month", paid.get(r.id)?.size);
        return { id: r.id, name: r.name, reward: r.pays_text || (r.pays_aed != null ? "AED " + r.pays_aed : "To be agreed"), rule: ruleLine(r), ready: !!r.ready,
          top: rows.slice(0, 3).map((x) => ({ who: map.get(x.sim)?.name, n: fmtN(x.n, r.unit) })), status: s.text, kind: s.kind };
      });
      const totals = [...per.entries()].filter(([s]) => map.get(s) && !map.get(s)!.notRanked)
        .map(([s, p]) => ({ who: map.get(s)!.name, net: r2(p.net) })).sort((a, c) => c.net - a.net).map((x, i) => ({ ...x, rank: i + 1 }));
      const hits = await reviewHits(db, staff, startIso(g.from), startIso(addDays(g.to, 1)));
      const rec = new Map<string, Row>();
      for (const h of hits) { if (h.state === "not_them") continue; const x = rec.get(h.emp) || { who: h.name, confirmed: 0, waiting: 0 }; x[h.state] += 1; rec.set(h.emp, x); }
      const recognition = [...rec.values()].sort((a, c) => c.confirmed - a.confirmed || c.waiting - a.waiting);
      // the knowledge test: SOPs passed (the monthly score's 10th point)
      const at = await all(() => db.from("learn_attempts").select("emp_id,passed").eq("topic", "sops").eq("passed", true));
      const sopsPassed = new Set(at.map((x) => String(x.emp_id).trim().replace(/^0+/, ""))).size;
      const req = await db.from("learn_required").select("emp_id", { count: "exact", head: true }).eq("topic", "sops").eq("required", true);
      return json({ ok: true, from: g.from, to: g.to, period: g.period, days: span.length, days_read: read.length,
        missing: span.filter((d) => !st.ok.has(d) && d < dubaiDay()), today_unread: span.includes(dubaiDay()),
        read_up_to: st.upTo, checked: st.checked, cards, totals, recognition,
        score: await scoreOf(db, st.start, map, sopsPassed, req.count ?? 0) });
    }

    if (action === "me") {
      if (!me.staff) return json({ ok: false, error: "staff_only" });
      const mine = [...map.values()].filter((x) => same(x.emp_id, me.emp));
      const month = dubaiDay().slice(0, 7), from = month + "-01" < st.start ? st.start : month + "-01", to = dubaiDay();
      const { rs, per } = await tally(db, from, to);
      const totals = [...per.entries()].filter(([s]) => map.get(s) && !map.get(s)!.notRanked).map(([s, p]) => ({ s, net: p.net })).sort((a, c) => c.net - a.net);
      const ids = new Set(mine.map((x) => String(x.sim_emp_id)));
      let myNet = 0; for (const s of ids) myNet += per.get(s)?.net || 0;
      const myRank = totals.findIndex((t) => ids.has(t.s)) + 1;
      let rewards = 0; const paid = payAll(rs, per, map);
      const rows = rs.map((r) => {
        const rr = ranked(r, per, map), pay = paid.get(r.id)!;
        let n = 0; for (const s of ids) n += per.get(s)?.r[r.id] || 0;
        let money = 0; for (const s of ids) money += pay.get(s) || 0; rewards += money;
        const pos = rr.findIndex((x) => ids.has(x.sim)) + 1, lead = rr[0];
        const need = r.min_qty != null ? r.min_qty + (r.unit ? " " + r.unit : "") + " needed" : "";
        let note = "";
        const by = rs.find((q) => q.replaces === r.id && [...ids].some((s) => paid.get(q.id)?.has(s)));
        if (r.kind === "each") note = by ? "Paid as " + by.name + " instead · " + by.pays_text : (r.pays_text || "") + (money ? " · AED " + money + " so far" : "");
        else if (r.kind === "reach") note = money ? "Reached · " + r.pays_text : r.min_qty != null ? fmtN(Math.max(0, Number(r.min_qty) - n), r.unit) + " to go · " + r.pays_text : ruleLine(r);
        else if (pos === 1) note = "Leading" + (r.min_qty == null || n >= Number(r.min_qty) ? (r.ready && r.pays_text ? " · " + r.pays_text : "") : " · " + need);
        else if (pos > 1 && lead) note = ordinal(pos) + " · " + map.get(lead.sim)?.name + " has " + fmtN(lead.n, r.unit);
        else note = need || ruleLine(r);
        if (!r.ready) note = (note ? note + " · " : "") + "rule to be agreed";
        return { name: r.name, note, n: fmtN(n, r.unit), money };
      });
      const hits = (await reviewHits(db, staff, new Date(Date.now() - 30 * 86400e3).toISOString(), new Date(Date.now() + 86400e3).toISOString()))
        .filter((h) => same(h.emp, me.emp) && h.state !== "not_them");
      const at = await all(() => db.from("learn_attempts").select("emp_id,passed,finished_at").eq("topic", "sops"));
      const myAt = at.filter((x) => same(x.emp_id, me.emp) && x.finished_at);
      const sops = myAt.some((x) => x.passed) ? "passed" : myAt.length ? "tried" : "todo";
      const tt = await targetTally(db, month, st.start);
      const targets = tt.ts.map((t) => { let n = 0; for (const s of ids) n += tt.per.get(s)?.[t.id] || 0; const goal = Number(t.target_qty);
        return { name: t.name, n: fmtN(n, t.unit), target: fmtN(goal, t.unit), done: n >= goal, note: n >= goal ? "Reached" : fmtN(goal - n, t.unit) + " to go" }; });
      return json({ ok: true, name: me.name, role: me.role, linked: ids.size > 0, pos_names: mine.map((x) => x.name), month, read_up_to: st.upTo, targets,
        rewards, net: r2(myNet), rank: myRank, of: totals.length, rows, reviews: { confirmed: hits.filter((h) => h.state === "confirmed").length, waiting: hits.filter((h) => h.state === "waiting").length }, sops });
    }

    if (!me.manager) return json({ ok: false, error: "not_manager" });

    if (action === "mgr") {
      const rs = await rules(db, false);
      const fam = await all(() => db.from("inc_sim_items").select("major,family,item").gte("day", addDays(dubaiDay(), -62)));
      const groups = new Map<string, Set<string>>(); const majors = new Set<string>();
      for (const x of fam) { majors.add(x.major); if (!groups.has(x.family)) groups.set(x.family, new Set()); groups.get(x.family)!.add(x.item); }
      const families = [...groups.entries()].filter(([f]) => f !== "Comment").map(([f, s]) => ({ family: f, items: [...s].sort() })).sort((a, c) => a.family.localeCompare(c.family));
      const linkedEmp = new Set([...map.values()].filter((x) => x.emp_id).map((x) => String(x.emp_id).trim()));
      const floor = staff.filter((s) => s.active && s.emp_id && !/chairman|ceo|consultant|housekeep|security|maintenance/i.test(String(s.role ?? "")));
      const names = [...map.values()].filter((x) => !x.emp_id).map((x) => {
        const g = guess(x.name, floor.filter((s) => !linkedEmp.has(String(s.emp_id).trim())));
        return { sim: x.sim_emp_id, pos: x.name, guess: g ? { emp: String(g.emp_id).trim(), name: g.name, role: g.role } : null };
      }).sort((a, c) => (a.guess ? 0 : 1) - (c.guess ? 0 : 1) || a.pos.localeCompare(c.pos));
      const links = [...map.values()].filter((x) => x.emp_id).map((x) => ({ sim: x.sim_emp_id, pos: x.name, emp: x.emp_id, name: x.staff?.name ?? "", by: x.linked_by })).sort((a, c) => a.pos.localeCompare(c.pos));
      const hits = (await reviewHits(db, staff, new Date(Date.now() - 60 * 86400e3).toISOString(), new Date(Date.now() + 86400e3).toISOString()));
      // payouts: this month provisional, plus last month if it is closed and not yet approved
      const cur = dubaiDay().slice(0, 7), prev = addDays(cur + "-01", -1).slice(0, 7);
      const months = [prev, cur].filter((m) => monthEnd(m) >= st.start);
      const pays = [] as Row[];
      for (const m of months) {
        const from = (m + "-01") < st.start ? st.start : m + "-01", end = monthEnd(m), to = end < dubaiDay() ? end : dubaiDay();
        const { rs: ar, per } = await tally(db, from, to);
        const lines: Row[] = [], paid = payAll(ar, per, map);
        for (const r of ar) { const rr = ranked(r, per, map); for (const [s, amt] of paid.get(r.id)!) lines.push({ rule: r.id, rule_name: r.name, sim: s, who: map.get(s)?.name, emp: map.get(s)?.emp_id ?? null, qty: rr.find((x) => x.sim === s)?.n ?? 0, amount: amt }); }
        const closed = end < dubaiDay() && daysBetween(from, end).every((d) => st.ok.has(d));
        const ap = await db.from("inc_payouts").select("emp_id,rule_id,amount,approved_by,approved_at").eq("month", m);
        pays.push({ month: m, closed, opens: addDays(end, 1), lines, total: lines.reduce((a, x) => a + x.amount, 0), people: new Set(lines.map((x) => x.sim)).size,
          approved: ap.data || [], unlinked: lines.filter((x) => !x.emp).length });
      }
      const tm = { prev: prevMonth(cur), cur, next: nextMonth(cur) };
      const targets: Record<string, Row[]> = {}; for (const m of [tm.prev, tm.cur, tm.next]) targets[m] = await targetsOf(db, m);
      return json({ ok: true, edit: me.edit, name: me.name, role: me.role, rules: rs, families, majors: [...majors].sort(), names, links, tmonths: tm, targets,
        staff: floor.map((s) => ({ emp: String(s.emp_id).trim(), name: s.name, role: s.role })).sort((a, c) => a.name.localeCompare(c.name)),
        reviews: hits.filter((h) => h.state === "waiting"), decided: hits.filter((h) => h.state !== "waiting").length, pays, read_up_to: st.upTo });
    }

    if (!me.edit) return json({ ok: false, error: "read_only" });

    if (action === "link") {
      const sim = String(b.sim ?? ""), emp = String(b.emp_id ?? "").trim();
      const e = map.get(sim); if (!e) return json({ ok: false, error: "no_pos_name" });
      if (emp && !staff.some((s) => s.active && String(s.emp_id ?? "").trim() === emp)) return json({ ok: false, error: "no_emp" });
      const r = await db.from("inc_sim_emp").update({ emp_id: emp || null, linked_by: emp ? me.name : null, linked_at: emp ? new Date().toISOString() : null }).eq("sim_emp_id", sim);
      if (r.error) throw new Error(r.error.message);
      return json({ ok: true });
    }
    if (action === "review") {
      const key = String(b.review_key ?? ""), emp = String(b.emp_id ?? "").trim();
      if (!key || !emp) return json({ ok: false, error: "bad_request" });
      const r = await db.from("inc_review_ok").upsert({ review_key: key, emp_id: emp, ok: !!b.ok, decided_by: me.name, decided_at: new Date().toISOString() });
      if (r.error) throw new Error(r.error.message);
      return json({ ok: true });
    }
    if (action === "rule_save") {
      const x = (b.rule || {}) as Row;
      const name = String(x.name ?? "").trim().slice(0, 60); if (!name) return json({ ok: false, error: "need_name" });
      const id = String(x.id ?? "").trim() || name.toLowerCase().replace(/[^a-z0-9]+/g, "-").replace(/^-|-$/g, "").slice(0, 40) + "-" + Date.now().toString(36);
      const arr = (v: unknown) => Array.isArray(v) ? v.map((s) => String(s).trim()).filter(Boolean).slice(0, 300) : [];
      const num = (v: unknown) => v === null || v === undefined || v === "" ? null : (isFinite(Number(v)) && Number(v) >= 0 ? Number(v) : NaN);
      const pays = num(x.pays_aed), min = num(x.min_qty), unitNet = num(x.min_unit_net);
      if ([pays, min, unitNet].some((v) => Number.isNaN(v))) return json({ ok: false, error: "bad_number" });
      const row = { id, name, kind: x.kind === "each" || x.kind === "reach" ? x.kind : "month", pays_aed: pays, pays_text: String(x.pays_text ?? "").trim().slice(0, 60) || (pays != null ? "AED " + pays + (x.kind === "each" ? " each" : " · month") : null),
        min_qty: min, unit: x.unit === "g" ? "g" : "", families: arr(x.families), items: arr(x.items), majors: arr(x.majors), min_unit_net: unitNet,
        ready: !!x.ready, open_question: String(x.open_question ?? "").trim().slice(0, 200) || null, sort: Number.isFinite(Number(x.sort)) ? Number(x.sort) : 100,
        active: x.active !== false, updated_by: me.name, updated_at: new Date().toISOString() };
      if (row.ready && row.pays_aed == null) return json({ ok: false, error: "ready_needs_pay" });
      if (row.kind === "reach" && row.min_qty == null) return json({ ok: false, error: "reach_needs_min" });
      if (row.ready && !row.families.length && !row.items.length && !(row.majors.length && row.min_unit_net)) return json({ ok: false, error: "ready_needs_buttons" });
      const r = await db.from("inc_rules").upsert(row);
      if (r.error) throw new Error(r.error.message);
      return json({ ok: true, id });
    }
    if (action === "target_save" || action === "target_delete" || action === "target_copy") {
      const cur = dubaiDay().slice(0, 7);
      if (action === "target_copy") {
        const from = String(b.from ?? ""), to = String(b.to ?? "");
        if (!MONTH_RE.test(from) || !MONTH_RE.test(to)) return json({ ok: false, error: "bad_request" });
        if (to < cur) return json({ ok: false, error: "month_past" });
        if ((await targetsOf(db, to)).length) return json({ ok: false, error: "month_has_targets" });
        const src = await targetsOf(db, from); if (!src.length) return json({ ok: false, error: "nothing_to_copy" });
        const rows = src.map((t, i) => ({ ...t, id: to + "-" + Date.now().toString(36) + "-" + i, month: to, updated_by: me.name, updated_at: new Date().toISOString() }));
        const r = await db.from("inc_targets").insert(rows); if (r.error) throw new Error(r.error.message);
        return json({ ok: true, copied: rows.length });
      }
      const x = (action === "target_delete" ? { id: b.id } : (b.target || {})) as Row;
      const id = String(x.id ?? "").trim();
      const old = id ? (await db.from("inc_targets").select("month").eq("id", id).maybeSingle()).data : null;
      if (old && String(old.month) < cur) return json({ ok: false, error: "month_past" });
      if (action === "target_delete") {
        if (!old) return json({ ok: false, error: "bad_request" });
        const r = await db.from("inc_targets").delete().eq("id", id); if (r.error) throw new Error(r.error.message);
        return json({ ok: true });
      }
      const month = String(x.month ?? ""); if (!MONTH_RE.test(month)) return json({ ok: false, error: "bad_request" });
      if (month < cur) return json({ ok: false, error: "month_past" });
      const name = String(x.name ?? "").trim().slice(0, 60); if (!name) return json({ ok: false, error: "need_name" });
      const arr = (v: unknown) => Array.isArray(v) ? v.map((q) => String(q).trim()).filter(Boolean).slice(0, 300) : [];
      const goal = Number(x.target_qty), unitNet = x.min_unit_net === "" || x.min_unit_net == null ? null : Number(x.min_unit_net);
      if (!isFinite(goal) || goal <= 0) return json({ ok: false, error: "target_needs_number" });
      if (unitNet != null && (!isFinite(unitNet) || unitNet < 0)) return json({ ok: false, error: "bad_number" });
      const row = { id: id || month + "-" + Date.now().toString(36), month, name, families: arr(x.families), items: arr(x.items), majors: arr(x.majors), min_unit_net: unitNet,
        unit: x.unit === "g" ? "g" : "", target_qty: goal, sort: Number.isFinite(Number(x.sort)) ? Number(x.sort) : 100, updated_by: me.name, updated_at: new Date().toISOString() };
      if (!row.families.length && !row.items.length && !(row.majors.length && row.min_unit_net)) return json({ ok: false, error: "ready_needs_buttons" });
      if (!id && (await targetsOf(db, month)).length >= 12) return json({ ok: false, error: "too_many_targets" });
      const r = await db.from("inc_targets").upsert(row); if (r.error) throw new Error(r.error.message);
      return json({ ok: true, id: row.id });
    }
    if (action === "approve") {
      const m = String(b.month ?? ""); if (!/^\d{4}-\d{2}$/.test(m)) return json({ ok: false, error: "bad_request" });
      const from = (m + "-01") < st.start ? st.start : m + "-01", end = monthEnd(m);
      if (!(end < dubaiDay()) || !daysBetween(from, end).every((d) => st.ok.has(d))) return json({ ok: false, error: "month_open" });
      const { rs, per } = await tally(db, from, end);
      const lines: Row[] = [], paid = payAll(rs, per, map);
      for (const r of rs) { const rr = ranked(r, per, map); for (const [s, amt] of paid.get(r.id)!) lines.push({ month: m, emp_id: map.get(s)?.emp_id ?? null, rule_id: r.id, qty: rr.find((x) => x.sim === s)?.n ?? 0, amount: amt, approved_by: me.name }); }
      if (lines.some((x) => !x.emp_id)) return json({ ok: false, error: "link_first" });
      if (lines.length) { const r = await db.from("inc_payouts").upsert(lines); if (r.error) throw new Error(r.error.message); }
      return json({ ok: true, lines: lines.length, total: lines.reduce((a, x) => a + x.amount, 0) });
    }
    return json({ ok: false, error: "bad_action" }, 400);
  } catch (e) {
    console.error(e);
    return json({ ok: false, error: "error", detail: String((e as Error)?.message ?? e).slice(0, 200) }, 500);
  }
});

function ordinal(n: number) { const s = ["th", "st", "nd", "rd"], v = n % 100; return n + (s[(v - 20) % 10] || s[v] || s[0]); }

// a suggested FOH person for a POS name: same first name, or first names one letter apart (Vesshunka / Veeshunka),
// or the POS name written as one word (Chozin / Cho Zin). Only a suggestion: a manager says yes.
function guess(pos: string, staff: Row[]): Row | null {
  const norm = (s: string) => s.toLowerCase().replace(/[^a-z ]/g, "").trim();
  const p = norm(pos), pt = p.split(/\s+/), pc = p.replace(/ /g, "");
  let best: Row | null = null, score = 0;
  for (const s of staff) {
    const n = norm(String(s.name)), nt = n.split(/\s+/), nc = n.replace(/ /g, "");
    let sc = 0;
    if (nt[0] === pt[0] && nt[0].length >= 3) sc = 3 + nt.filter((t) => pt.includes(t)).length;
    else if (pc.startsWith(nc) && nc.length >= 4) sc = 3;
    else if (lev(nt[0], pt[0]) <= 1 && nt[0].length >= 6 && pt[0].length >= 6) sc = 2;
    else if (nt.length > 1 && nt.every((t) => pt.includes(t))) sc = 3;
    if (sc > score) { score = sc; best = s; }
  }
  return best;
}
function lev(a: string, b: string) {
  const d = Array.from({ length: a.length + 1 }, (_, i) => [i, ...Array(b.length).fill(0)]);
  for (let j = 1; j <= b.length; j++) d[0][j] = j;
  for (let i = 1; i <= a.length; i++) for (let j = 1; j <= b.length; j++) d[i][j] = Math.min(d[i - 1][j] + 1, d[i][j - 1] + 1, d[i - 1][j - 1] + (a[i - 1] === b[j - 1] ? 0 : 1));
  return d[a.length][b.length];
}
