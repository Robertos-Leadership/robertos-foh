// learn — FOH Learning section, server side (2 Nov 2026). Same engine as the Food & Beverage test (fbtest):
// questions are BUILT here from the live Food Bible and wine list, the answer key never reaches a phone,
// the clock is the server's. A topic reaches the team only after it is checked (by the job title that owns it)
// and approved (an Admin). Pass = 4 of 5 (80%; the sommelier's 15-question Wine set: 12); best kept; Allergens expire after 12 months.
// 3 tries (Alessandro, 30 Nov 2026): after 3 tries without a pass the topic locks until the person goes through the
// whole topic again in Learning (study | study_done), which gives 3 more. Counted from RULE_FROM, so tries made under
// the old "as often as you like" rule do not lock anyone.
//   me | start | answer | result | resume | abandon     staff, by Employee ID (foh_staff only)
//   check (checker's Employee ID or app login) | approve | reopen (Admin app login) | board (manager app login)
// The SOP test (Alessandro, 4 Dec 2026): topic "sops". Its questions are the checked ones in "SOPs & policies", each
// position asked only about its own list. It has no check-then-approve gate: the Restaurant Manager (or an Admin)
// switches it on and off himself (sop_setup | go_live), so it goes live when the training is done and not before.
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";
import { buildTopic, publicQ, isRight, QUESTIONS_PER_TEST, fixedTopic, passMark, validQ, AL, sopTopic, sopCount, sopOk } from "./gen.ts";
import type { Data, Q, Dish, SopDoc } from "./gen.ts";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
type Row = Record<string, any>;

const K_URL = Deno.env.get("KITCHEN_URL") ?? "https://zrpglswalgjbtghudmhu.supabase.co";
const K_ANON = Deno.env.get("KITCHEN_ANON") ?? "";
const GRACE_MS = 2500;          // network time between the server sending a question and the phone showing it
const SAT_PRACTICE_STALE_MS = 2 * 3600 * 1000;

const sb = () => createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);

// ---- the Food Bible data, from the Kitchen project, cached for ten minutes -----------------------------------
async function kget(path: string): Promise<Row[]> {
  const r = await fetch(K_URL + "/rest/v1/" + path, { headers: { apikey: K_ANON, Authorization: "Bearer " + K_ANON } });
  if (!r.ok) throw new Error("kitchen " + r.status);
  return await r.json();
}
async function kall(path: string): Promise<Row[]> {
  const out: Row[] = []; const sep = path.includes("?") ? "&" : "?";
  for (let off = 0; off < 20000; off += 1000) {
    const rows = await kget(path + sep + "limit=1000&offset=" + off);
    out.push(...rows); if (rows.length < 1000) break;
  }
  return out;
}
interface Book { data: Data; menus: Row[]; on: Record<string, string[]>; allWines: Row[] }
let CACHE: { at: number; book: Book } | null = null;
async function foodData(): Promise<Book> {
  if (CACHE && Date.now() - CACHE.at < 600000) return CACHE.book;
  const [main, all, links, wines, pairs, menus, rmenus] = await Promise.all([
    kall("recipes?kind=eq.main&archived=is.false&select=id,name,section,method,allergens&order=name"),
    kall("recipes?select=id,allergens&order=id"),
    kall("recipe_lines?child_recipe_id=not.is.null&select=recipe_id,child_recipe_id&order=id"),
    kall("fb_wines?select=id,style,name,region,grapes,notes,edition,active&order=position"),
    kall("fb_wine_pairings?select=wine_id,recipe_id,rank,why&order=recipe_id"),
    // the menus the Bible lets a reader open: this is what decides which dishes they could have read
    kall("menus?venue_id=eq.robertos-difc&archived=is.false&active=is.true&select=id,name,running,position,parent_id&order=position,name"),
    kall("recipe_menus?select=recipe_id,menu_id&order=recipe_id"),
  ]);
  const ALL: Record<string, Row> = {}; all.forEach((r) => (ALL[r.id] = r));
  const LINKS: Record<string, string[]> = {}; links.forEach((l) => (LINKS[l.recipe_id] = (LINKS[l.recipe_id] || []).concat(l.child_recipe_id)));
  // allergens a dish carries = its own ticks + every sub-recipe's, exactly as food-bible.html withInherited()
  const inherited = (id: string, own: string[]) => {
    const out = (own || []).slice(); const seen: Record<string, number> = {};
    (function walk(i: string) {
      if (!i || seen[i]) return; seen[i] = 1;
      ((ALL[i] && ALL[i].allergens) || []).forEach((k: string) => { if (!out.includes(k)) out.push(k); });
      (LINKS[i] || []).forEach(walk);
    })(id);
    return out;
  };
  const dishes: Dish[] = [];
  main.forEach((r) => {
    const m = r.method || {};
    // no ticks = not used: an untouched allergen row looks the same as "no allergens"
    if (!r.name || !Array.isArray(r.allergens) || !r.allergens.length || !m.ing) return;
    dishes.push({
      id: r.id, name: String(r.name).trim(), section: r.section || "", diet: m.diet === "vegan" || m.diet === "vegetarian" ? m.diet : "",
      all: inherited(r.id, r.allergens), ing: String(m.ing).split("\n").map((s) => s.trim()).filter(Boolean),
      // the other things the Bible page shows a reader: the guest description, the story, the garnish, the service note
      desc: String(m.foh || "").trim(), story: String(m.story || "").trim(),
      garnish: String(m.garnish || "").split("\n").map((s) => s.trim()).filter(Boolean), more: String(m.more || "").trim(),
    });
  });
  const data: Data = { dishes, wines: wines as any, pairings: pairs as any };
  const on: Record<string, string[]> = {};
  rmenus.forEach((r) => (on[r.recipe_id] = (on[r.recipe_id] || []).concat(r.menu_id)));
  const book: Book = { data, menus, on, allWines: wines };
  CACHE = { at: Date.now(), book };
  return book;
}

// What the team could have read: the dishes on one menu (a month inside it counts, as in the Bible's own picker).
// The wines are the whole by-the-glass list, because the Bible's wine side shows all of it.
// ---- the wine test setup the sommelier keeps: which edition the Wine test is built from, and which wines are left out --
interface WineSet { edition: string; off: string[]; extra: Row[]; edit: Record<string, Row>; qs: Q[] }
async function wineSet(db: ReturnType<typeof sb>): Promise<WineSet> {
  const r = await db.from("learn_settings").select("key,val").in("key", ["wine_edition", "wine_off", "wine_extra", "wine_edit", "wine_questions"]);
  const g = (k: string) => ((r.data || []).find((x: Row) => x.key === k) || {}).val;
  return { edition: typeof g("wine_edition") === "string" ? g("wine_edition") : "", off: Array.isArray(g("wine_off")) ? g("wine_off") : [],
    extra: Array.isArray(g("wine_extra")) ? g("wine_extra") : [], edit: g("wine_edit") && typeof g("wine_edit") === "object" && !Array.isArray(g("wine_edit")) ? g("wine_edit") : {},
    // the sommelier's own question set (10 Nov 2026): when it is there, the Wine test is exactly these questions
    qs: Array.isArray(g("wine_questions")) ? (g("wine_questions") as unknown[]).filter(validQ) : [] };
}
// The Kitchen's wines as the sommelier has corrected them here, plus the wines added here. The Kitchen rows are never written.
function mergedWines(book: Book, set: WineSet): Row[] {
  return book.allWines.map((w) => (set.edit[w.id] ? { ...w, ...set.edit[w.id] } : w)).concat(set.extra.map((x) => ({ ...x, active: book.allWines.some((k) => k.edition === x.edition && k.active) })));
}
// no edition chosen = the Kitchen's own active wines, as before
function testWines(book: Book, set: WineSet): Row[] {
  return mergedWines(book, set).filter((w) => (set.edition ? w.edition === set.edition : w.active) && !set.off.includes(w.id));
}
function scoped(book: Book, menuId: string, set: WineSet): Data {
  const kid: Record<string, string> = {}; book.menus.forEach((m) => { if (m.parent_id) kid[m.id] = m.parent_id; });
  const dishes = book.data.dishes.filter((d) => (book.on[d.id] || []).some((id) => id === menuId || kid[id] === menuId));
  return { dishes, wines: testWines(book, set) as any, pairings: book.data.pairings };
}
function runningMenu(book: Book): Row | null {
  return book.menus.find((m) => m.running && !m.parent_id) || book.menus.find((m) => m.running) || null;
}
// one test's questions: the sommelier's fixed set for Wine when there is one, otherwise built from the Bible
function testQs(book: Book, menuId: string, set: WineSet, key: string, seed: number, n = QUESTIONS_PER_TEST): Q[] {
  if (key === "wine" && set.qs.length) return fixedTopic(set.qs, seed);
  return buildTopic(scoped(book, menuId, set), key, seed, n);
}
// how many questions a topic's test has and how many pass it (the fixed Wine set is longer than 5)
const sizeOf = (key: string, set: WineSet, sop = SOP_N) => (key === "sops" ? sop : key === "wine" && set.qs.length ? set.qs.length : QUESTIONS_PER_TEST);
const sizing = (key: string, set: WineSet, sop = SOP_N) => ({ n: sizeOf(key, set, sop), need: passMark(sizeOf(key, set, sop)) });

// ---- the SOP test: each position's own questions, from the pages the managers checked in "SOPs & policies" ---------
const SOP_N = 10;                               // questions in one SOP test (fewer only if a list holds fewer); pass = 80%
// position -> list. The SAME rule as the sop function's grpOf(): a person is tested on the list they read and signed.
function sopGrpOf(section: string, role: string): string | null {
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
  return null;
}
const SOP_GRPS: [string, string][] = [["host", "Hostess and reservations"], ["service", "Dining room"], ["service_lead", "Head waiters and supervisors"], ["runner", "Runners"],
  ["bar", "Bar"], ["bar_lead", "Bar supervisor"], ["sommelier", "Sommeliers"], ["barista", "Baristas and barbacks"], ["cashier", "Cashiers"], ["security", "Security"], ["manager", "Managers"]];
const sopGrpName = (g: string) => (SOP_GRPS.find((x) => x[0] === g) || [g, g])[1];
const SOP_FOLDER: Record<string, string> = { host: "Hostess", bar: "Bar", dining: "Dining room", gx: "Guest experience", rest_pol: "Restaurant policies", lounge_pol: "Lounge policies" };
interface SopBook { pools: Record<string, (SopDoc & { folder: string })[]>; skip: string[] }
async function sopBook(db: ReturnType<typeof sb>): Promise<SopBook> {
  const [docs, map, set] = await Promise.all([
    db.from("sop_docs").select("code,title,folder,questions").eq("active", true).eq("q_status", "checked").order("code").limit(1000),
    db.from("sop_map").select("grp,code").order("code").limit(5000),
    db.from("sop_settings").select("key,val").eq("key", "not_required"),
  ]);
  if (docs.error || map.error) throw new Error("sop book");
  const byCode: Record<string, Row> = {}; (docs.data || []).forEach((d: Row) => (byCode[d.code] = d));
  const pools: SopBook["pools"] = {};
  (map.data || []).forEach((m: Row) => { const d = byCode[m.code]; if (d && sopCount([d as SopDoc]) > 0) (pools[m.grp] = pools[m.grp] || []).push(d as any); });
  const raw = ((set.data || [])[0] || {}).val;
  return { pools, skip: Array.isArray(raw) ? raw.map((x: unknown) => String(x ?? "").trim()).filter(Boolean) : [] };
}
// the list one person is tested on: none for people the SOPs are not asked of, or whose position has no list
function sopGrp(book: SopBook, emp: unknown, section: unknown, role: unknown): string | null {
  if (book.skip.some((x) => same(emp, x))) return null;
  const g = sopGrpOf(String(section ?? ""), String(role ?? ""));
  return g && (book.pools[g] || []).length ? g : null;
}
const sopSize = (book: SopBook, grp: string | null) => (grp ? Math.min(SOP_N, sopCount(book.pools[grp] || [])) : SOP_N);
// ---- who is asking -------------------------------------------------------------------------------------------
const same = (a: unknown, raw: string) => {
  const s = String(a ?? "").trim(); if (!s) return false; if (s === raw) return true;
  const x = parseInt(s, 10), y = parseInt(raw, 10); return !isNaN(x) && !isNaN(y) && x === y;
};
// Every way one Employee ID has been typed (860, 0860, 000860): tries used to be saved under the typed form, so a
// person's history is read by all of them. New tries are saved under the foh_staff form (16 Nov 2026).
function idForms(id: string): string[] {
  const s = String(id ?? "").trim(); if (!s) return [];
  if (!/^\d+$/.test(s)) return [s];
  const n = String(parseInt(s, 10)); const out = new Set<string>([s, n]);
  for (let len = n.length + 1; len <= 8; len++) out.add(n.padStart(len, "0"));
  return [...out];
}
// an abandoned try is closed with no score and no time; it is not a real try
const left = (a: Row) => !!a.finished_at && !a.passed && !(a.total_ms > 0);
// the manager's numbers for one person and one topic: real tries in order, first score, which try passed, time
function statsOf(key: string, atts: Row[]) {
  const mine = atts.filter((a) => a.topic === key).sort((x, y) => new Date(x.started_at).getTime() - new Date(y.started_at).getTime());
  const done = mine.filter((a) => a.finished_at && !left(a));
  const pi = done.findIndex((a) => a.passed);
  const ms = done.reduce((s, a) => s + (a.total_ms || 0), 0);
  return { done: done.length, left: mine.filter(left).length, open: mine.some((a) => !a.finished_at), first: done.length ? done[0].score : null,
    pass_try: pi < 0 ? null : pi + 1, sum_ms: ms, last_at: mine.length ? mine[mine.length - 1].started_at : null };
}

// ---- 3 tries, then go through the topic again (Alessandro, 30 Nov 2026) -------------------------------------------
const MAX_TRIES = 3;
const RULE_FROM = "2026-11-30T00:00:00Z";      // tries before the rule existed are not counted
const STUDY_MS = 4000;                         // the least time one card of the topic stays on screen
const STUDY_STALE_MS = 3 * 3600 * 1000;        // a walk-through left open longer than this starts again
const ms0 = (x: unknown) => (x ? new Date(String(x)).getTime() : 0);
// tries left on one topic: failed real tries since the latest of (a pass, a finished walk-through, the rule start)
function triesOf(t: Row, atts: Row[], studies: Row[]) {
  const key = t.key;
  if (stateOf(t, atts).state === "passed") return { tries_left: MAX_TRIES, locked: false };
  let from = ms0(RULE_FROM);
  atts.forEach((a) => { if (a.topic === key && a.passed && a.finished_at) from = Math.max(from, ms0(a.finished_at)); });
  studies.forEach((x) => { if (x.topic === key && x.finished_at) from = Math.max(from, ms0(x.finished_at)); });
  const failed = atts.filter((a) => a.topic === key && a.finished_at && !a.passed && !left(a) && ms0(a.started_at) > from).length;
  return { tries_left: Math.max(0, MAX_TRIES - failed), locked: failed >= MAX_TRIES };
}
async function studiesOf(db: ReturnType<typeof sb>, emp?: string): Promise<Row[]> {
  let q = db.from("learn_study").select("emp_id,topic,finished_at").not("finished_at", "is", null).limit(5000);
  if (emp !== undefined) q = q.in("emp_id", idForms(emp));
  const r = await q;
  return r.data || [];
}
async function triesNow(db: ReturnType<typeof sb>, emp: string, t: Row) {
  const past = await db.from("learn_attempts").select("topic,started_at,finished_at,score,passed,total_ms").in("emp_id", idForms(emp)).eq("topic", t.key).not("finished_at", "is", null);
  return triesOf(t, past.data || [], await studiesOf(db, emp));
}
// the whole topic, one card per dish or wine, from the same data the test is built from
function studyCards(book: Book, menuId: string, set: WineSet, key: string): Row[] {
  const d = scoped(book, menuId, set);
  const al = (ks: string[]) => ks.map((k) => AL[k] || k);
  const bySec = (a: Dish, b: Dish) => String(a.section).localeCompare(String(b.section)) || a.name.localeCompare(b.name);
  if (key === "wine") {
    const ord: Record<string, number> = { sparkling: 0, white: 1, rose: 2, red: 3 };
    return (d.wines as Row[]).slice().sort((a, b) => (ord[a.style] ?? 9) - (ord[b.style] ?? 9) || String(a.name).localeCompare(String(b.name)))
      .map((w) => ({ title: w.name, sub: [w.style, w.region].filter(Boolean).join(" · "),
        parts: [["Grapes", w.grapes || ""], ["Notes", w.notes || ""]].filter((x) => x[1]) }));
  }
  if (key === "allergens") {
    return d.dishes.slice().sort(bySec).map((x) => ({ title: x.name, sub: x.section,
      parts: [["Allergens", al(x.all).join(", ")], ["Diet", x.diet], ["Ingredients", x.ing.join(", ")]].filter((p) => p[1]) }));
  }
  return d.dishes.slice().sort(bySec).map((x) => ({ title: x.name, sub: x.section,
    parts: [["For the guest", x.desc], ["Ingredients", x.ing.join(", ")], ["The story", x.story], ["Garnish", x.garnish.join(", ")],
      ["Service", x.more], ["Allergens", al(x.all).join(", ")], ["Diet", x.diet]].filter((p) => p[1]) }));
}

// ---- who is asking: FOH staff only (the Kitchen's own Learning is separate) -------------------------------------
async function fohStaff(db: ReturnType<typeof sb>, raw: string): Promise<{ name: string; role: string; id: string; section: string } | null> {
  raw = String(raw ?? "").trim(); if (!raw) return null;
  const f = await db.from("foh_staff").select("name,emp_id,role,section").eq("active", true);
  const hit = (f.data || []).find((s: Row) => same(s.emp_id, raw));
  return hit ? { name: String(hit.name), role: String(hit.role ?? ""), id: String(hit.emp_id ?? "").trim(), section: String(hit.section ?? "") } : null;
}
// the master codes open every module for viewing (Francesco's standing rule): 1212 and the personal codes checked in
// the database. A master code READS (the team board); it never takes a test, checks or approves.
async function masterName(db: ReturnType<typeof sb>, raw: unknown): Promise<string | null> {
  const c = String(raw ?? "").trim(); if (!c) return null;
  if (c === "1212") return "Admin";
  try { const r = await db.rpc("foh_master_check", { p_code: c }); return r && typeof r.data === "string" && r.data ? r.data : null; } catch (_e) { return null; }
}
async function appUser(db: ReturnType<typeof sb>, jwt: unknown): Promise<{ name: string; title: string; admin: boolean; manager: boolean } | null> {
  const t = String(jwt ?? "").trim(); if (t.length < 20) return null;
  const u = await db.auth.getUser(t);
  const email = String(u.data?.user?.email ?? "").trim().toLowerCase(); if (!email) return null;
  const r = await db.from("app_users").select("name,title,is_admin").eq("email", email).limit(1);
  const row = ((r.data && r.data[0]) || undefined) as Row | undefined; if (!row) return null;
  const title = String(row.title ?? "");
  return { name: String(row.name || email), title, admin: !!row.is_admin, manager: !!row.is_admin || /manager/i.test(title) };
}

// ---- who must pass what (Francesco, 11 Nov 2026: nothing is compulsory by default) ----------------------------------
// A manager picks, on the board, which topic each person must pass (table learn_required; switching it off sets
// required=false, rows are never deleted). Anyone can still take any open topic. The board lists the floor team:
// housekeeping, security, maintenance, consultants and the chairman are left off unless assigned or already tried.
export function onFloor(role: string): boolean {
  return !/housekeep|security|maintenance|consultant|chairman/.test(role.toLowerCase());
}
async function assigned(db: ReturnType<typeof sb>, emp?: string): Promise<Set<string>> {
  let q = db.from("learn_required").select("emp_id,topic").eq("required", true);
  if (emp !== undefined) q = q.eq("emp_id", emp);
  const r = await q;
  return new Set((r.data || []).map((x: Row) => String(x.emp_id).trim() + "|" + x.topic));
}

const PASS_VALID = (t: Row, at: string) => !t.expires_months || Date.now() < new Date(at).setMonth(new Date(at).getMonth() + t.expires_months);

// a topic's state for one person, from their finished attempts
function stateOf(t: Row, atts: Row[]) {
  const mine = atts.filter((a) => a.topic === t.key && a.finished_at);
  const passes = mine.filter((a) => a.passed).sort((x, y) => new Date(y.finished_at).getTime() - new Date(x.finished_at).getTime());
  const best = mine.slice().sort((x, y) => (y.score ?? 0) - (x.score ?? 0) || (x.total_ms ?? 1e12) - (y.total_ms ?? 1e12))[0] || null;
  const last = passes[0] || null;
  let state = "not_yet";
  if (last) state = PASS_VALID(t, last.finished_at) ? "passed" : "expired";
  else if (mine.length) state = "tried";
  const expires = last && t.expires_months ? new Date(new Date(last.finished_at).setMonth(new Date(last.finished_at).getMonth() + t.expires_months)).toISOString() : null;
  return { state, tries: mine.length, best: best ? { score: best.score, ms: best.total_ms } : null, passed_at: last ? last.finished_at : null, expires };
}

function mark(qs: Q[], ans: Row[]) {
  let score = 0, total = 0, away = 0;
  qs.forEach((q, i) => {
    const a = ans[i] || { pick: null, ms: q.secs * 1000, out: true, away: 0 };
    total += a.ms; away += a.away || 0;
    if (!a.out && isRight(q, a.pick)) score++;
  });
  return { score, total_ms: total, away, passed: score >= passMark(qs.length) };
}
function review(qs: Q[], ans: Row[]) {
  return qs.map((q, i) => {
    const a = ans[i] || { pick: null, ms: 0, out: true };
    return { ...publicQ(q), correct: q.correct, note: q.note, pick: a.pick, ms: a.ms, out: !!a.out, right: !a.out && isRight(q, a.pick) };
  });
}
function resultOf(at: Row, topic: Row, m: ReturnType<typeof mark>, ans: Row[]) {
  return { attempt: at.id, topic: topic.key, topic_name: topic.name, name: at.name, score: m.score, total: at.qs.length, pass_mark: passMark(at.qs.length), passed: m.passed, total_ms: m.total_ms, review: review(at.qs, ans) };
}
function frame(at: Row, topic: Row, resumed: boolean) {
  const q: Q = at.qs[at.cur];
  const left = Math.max(0, q.secs * 1000 - (Date.now() - new Date(at.sent_at).getTime()));
  return { ok: true, attempt: at.id, topic: topic.key, topic_name: topic.name, resumed, idx: at.cur, total: at.qs.length, left_ms: left, q: publicQ(q) };
}

// ---- the handler -----------------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Row = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "body" }, 400); }
  const db = sb();
  const emp = String(b.emp ?? "").trim();
  const action = String(b.action ?? "");
  try {
    const topicsQ = await db.from("learn_topics").select("*").order("position");
    const TOPICS: Row[] = topicsQ.data || [];
    const topicOf = (k: unknown) => TOPICS.find((t) => t.key === String(k ?? ""));
    const open = (t: Row) => t.built && t.status === "approved";
    const SOPS = topicOf("sops");

    // ----------------------------------------------------------------- who am I, and what is on my list
    if (action === "me") {
      const [st, au, mn] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt), masterName(db, emp)]);
      if (!st && !au && !mn) return json({ ok: false, error: "no_emp" });
      const out: Row = { ok: true, name: st ? st.name : au ? au.name : mn, staff: !!st, manager: !!au?.manager || (!st && !!mn), admin: !!au?.admin, master: !st && !!mn };
      if (st) {
        const at = await db.from("learn_attempts").select("topic,started_at,finished_at,score,passed,total_ms").in("emp_id", idForms(st.id)).not("finished_at", "is", null);
        const sts = await studiesOf(db, st.id);
        const need = await assigned(db, st.id);
        const ws = await wineSet(db);
        out.role = st.role;
        // the SOP test is only on the list of people whose position has an SOP list
        const sk = SOPS && SOPS.built ? await sopBook(db) : null;
        const myGrp = sk ? sopGrp(sk, st.id, st.section, st.role) : null;
        out.topics = TOPICS.filter((t) => !(t.key === "sops" && sk && !myGrp)).map((t) => ({ key: t.key, name: t.name, blurb: t.blurb, open: open(t), required: need.has(st.id + "|" + t.key), expires_months: t.expires_months,
          ...(t.key === "sops" && myGrp ? { list: sopGrpName(myGrp), manual: true } : {}),
          ...sizing(t.key, ws, sk ? sopSize(sk, myGrp) : SOP_N), ...stateOf(t, at.data || []), ...triesOf(t, at.data || [], sts) }));
      }
      // a checker (by job title) sees the topics waiting for their check; an Admin sees the ones waiting for approval
      const mayCheck = (t: Row) => !!((st && new RegExp(t.checker_re, "i").test(st.role)) || (au && new RegExp(t.checker_re, "i").test(au.title)));
      out.wine_editor = !!((st && /sommelier/i.test(st.role)) || (au && (au.admin || /sommelier/i.test(au.title))));
      // the SOP test has no check-then-approve gate: its owner (or an Admin) switches it on and off (manual)
      // a master code (1212 or a personal one) can switch it too: master codes open everything (Francesco, 4 Dec 2026)
      out.review = TOPICS.filter((t) => t.built).map((t) => (t.key === "sops"
        ? { key: t.key, name: t.name, status: t.status, checker_for: t.checker_for, checked_by: t.checked_by, approved_by: t.approved_by, approved_at: t.approved_at,
          mine: mayCheck(t), manual: true, can_live: mayCheck(t) || !!au?.admin || (!st && !!mn), can_check: false, can_approve: false, can_reopen: false }
        : { key: t.key, name: t.name, status: t.status, checker_for: t.checker_for, checked_by: t.checked_by, approved_by: t.approved_by,
          mine: mayCheck(t), can_check: mayCheck(t) && t.status === "draft", can_approve: !!au?.admin && t.status === "checked", can_reopen: !!au?.admin && t.status !== "draft" })).filter((x: Row) => x.can_check || x.can_approve || x.can_reopen || x.can_live || x.mine || (au && au.manager));
      return json(out);
    }

    // ----------------------------------------------------------------- the gate: check, approve, reopen
    // ----------------------------------------------------------------- the SOP test: what each position is asked, and the switch
    if (action === "sop_setup" || action === "go_live") {
      const t = SOPS; if (!t || !t.built) return json({ ok: false, error: "no_topic" });
      const [st, au] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt)]);
      const re = new RegExp(t.checker_re, "i");
      // a master code (1212 or a personal one) also switches it on and off: master codes open everything (Francesco, 4 Dec 2026)
      const mn = !st ? await masterName(db, emp) : null;
      const owner = st && re.test(st.role) ? st.name : au && (au.admin || re.test(au.title)) ? au.name : mn;
      const reader = owner || (au && au.manager ? au.name : null);
      if (!reader) return json({ ok: false, error: "not_manager" }, 403);
      const book = await sopBook(db);
      const sf = await db.from("foh_staff").select("emp_id,role,section,end_date,in_schedule").eq("active", true);
      const count: Record<string, number> = {};
      (sf.data || []).forEach((p: Row) => { if (p.end_date || p.in_schedule === false || !p.emp_id) return; const g = sopGrp(book, p.emp_id, p.section, p.role); if (g) count[g] = (count[g] || 0) + 1; });
      const groups = SOP_GRPS.map(([g, name]) => { const docs = book.pools[g] || []; const q = sopCount(docs); const n = Math.min(SOP_N, q); return { grp: g, name, people: count[g] || 0, pages: docs.length, questions: q, n, need: passMark(n) }; });
      if (action === "go_live") {
        if (!owner) return json({ ok: false, error: "not_checker" }, 403);
        const on = b.on === true, now = new Date().toISOString();
        if (on && !groups.some((g) => g.people > 0 && g.n > 0)) return json({ ok: false, error: "not_ready" });
        const v = on ? { status: "approved", checked_by: owner, checked_at: now, approved_by: owner, approved_at: now } : { status: "draft", checked_by: null, checked_at: null, approved_by: null, approved_at: null };
        const up = await db.from("learn_topics").update(v).eq("key", "sops").select("status,approved_by,approved_at");
        if (up.error || !up.data || !up.data[0]) return json({ ok: false, error: "db" }, 500);
        Object.assign(t, up.data[0]);
      }
      return json({ ok: true, by: reader, can: !!owner, name: t.name, live: t.status === "approved", live_by: t.status === "approved" ? t.approved_by : null, live_at: t.status === "approved" ? t.approved_at : null,
        owner: t.checker_for, groups, people: groups.reduce((s, g) => s + g.people, 0) });
    }

    if (action === "check" || action === "approve" || action === "reopen") {
      const t = topicOf(b.topic); if (!t || !t.built) return json({ ok: false, error: "no_topic" });
      if (t.key === "sops") return json({ ok: false, error: "state" });   // switched on and off with go_live, never through this gate
      const [st, au] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt)]);
      const re = new RegExp(t.checker_re, "i");
      if (action === "check") {
        const who = st && re.test(st.role) ? st.name : au && re.test(au.title) ? au.name : null;
        if (!who) return json({ ok: false, error: "not_checker" }, 403);
        if (t.status !== "draft") return json({ ok: false, error: "state" });
        const up = await db.from("learn_topics").update({ status: "checked", checked_by: who, checked_at: new Date().toISOString() }).eq("key", t.key).eq("status", "draft").select("key");
        return json({ ok: !!(up.data && up.data[0]) });
      }
      if (!au || !au.admin) return json({ ok: false, error: "not_admin" }, 403);
      if (action === "approve") {
        if (t.status !== "checked") return json({ ok: false, error: "state" });
        const up = await db.from("learn_topics").update({ status: "approved", approved_by: au.name, approved_at: new Date().toISOString() }).eq("key", t.key).eq("status", "checked").select("key");
        return json({ ok: !!(up.data && up.data[0]) });
      }
      const up = await db.from("learn_topics").update({ status: "draft", checked_by: null, checked_at: null, approved_by: null, approved_at: null }).eq("key", t.key).select("key");
      return json({ ok: !!(up.data && up.data[0]) });
    }

    // ----------------------------------------------------------------- a checker (or Admin) reads a fresh sample WITH the answers
    if (action === "sample") {
      const t = topicOf(b.topic); if (!t || !t.built) return json({ ok: false, error: "no_topic" });
      const [st, au] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt)]);
      const re = new RegExp(t.checker_re, "i");
      if (t.key === "sops") {
        // any manager may read a position's questions with the answers; a master code too (it only reads)
        if (!((st && re.test(st.role)) || (au && au.manager) || (!st && (await masterName(db, emp))))) return json({ ok: false, error: "not_checker" }, 403);
        const sk = await sopBook(db);
        const g = SOP_GRPS.map((x) => x[0]).includes(String(b.grp ?? "")) ? String(b.grp) : "service";
        const qs = sopTopic(sk.pools[g] || [], Math.floor(Math.random() * 4294967295), SOP_N);
        return json({ ok: true, topic: t.key, topic_name: t.name, sop: true, grp: g, grp_name: sopGrpName(g), pages: (sk.pools[g] || []).length, questions: sopCount(sk.pools[g] || []),
          review: qs.map((q) => ({ ...publicQ(q), correct: q.correct, note: q.note })) });
      }
      if (!((st && re.test(st.role)) || (au && (au.admin || re.test(au.title))))) return json({ ok: false, error: "not_checker" }, 403);
      const book = await foodData();
      const menu = book.menus.find((m) => m.running && /a la carte/i.test(String(m.name))) || runningMenu(book);
      if (!menu) return json({ ok: false, error: "not_ready" });
      const qs = testQs(book, menu.id, await wineSet(db), t.key, Math.floor(Math.random() * 4294967295), 10);
      return json({ ok: true, topic: t.key, topic_name: t.name, menu: menu.name, review: qs.map((q) => ({ ...publicQ(q), correct: q.correct, note: q.note })) });
    }

    // ----------------------------------------------------------------- the sommelier keeps the wine test setup
    if (action === "wines" || action === "wine_set" || action === "wine_save" || action === "wine_remove") {
      const [st, au] = await Promise.all([fohStaff(db, emp), appUser(db, b.jwt)]);
      const who = st && /sommelier/i.test(st.role) ? st.name : au && (au.admin || /sommelier/i.test(au.title)) ? au.name : null;
      if (!who) return json({ ok: false, error: "not_sommelier" }, 403);
      const book = await foodData();
      const eds = Array.from(new Set(book.allWines.map((w) => String(w.edition)))).sort();
      const activeEd = (book.allWines.find((w) => w.active) || {}).edition || "";
      let reset = false;
      // new or changed wine content has to be checked again before the team is tested on it
      const resetWine = async () => {
        const t = TOPICS.find((x) => x.key === "wine");
        if (t && t.status !== "draft") { await db.from("learn_topics").update({ status: "draft", checked_by: null, checked_at: null, approved_by: null, approved_at: null }).eq("key", "wine"); t.status = "draft"; reset = true; }
      };
      if (action === "wine_save" || action === "wine_remove") {
        const cur = await wineSet(db);
        const now = new Date().toISOString();
        const all = mergedWines(book, cur);
        const id = String(b.id ?? "");
        if (action === "wine_remove") {
          if (!id.startsWith("x-") || !cur.extra.some((w) => w.id === id)) return json({ ok: false, error: "no_wine" });
          const a = await db.from("learn_settings").upsert({ key: "wine_extra", val: cur.extra.filter((w) => w.id !== id), by: who, at: now });
          const c = await db.from("learn_settings").upsert({ key: "wine_off", val: cur.off.filter((x) => x !== id), by: who, at: now });
          if (a.error || c.error) return json({ ok: false, error: "db" }, 500);
          await resetWine();
        } else {
          const one = (v: unknown, n: number) => String(v ?? "").replace(/\s+/g, " ").trim().slice(0, n);
          const name = one(b.name, 80), style = one(b.style, 12).toLowerCase();
          if (name.length < 2) return json({ ok: false, error: "wine_name" });
          if (!["sparkling", "white", "rose", "red"].includes(style)) return json({ ok: false, error: "wine_style" });
          const fields = { name, style, region: one(b.region, 80), grapes: one(b.grapes, 120), notes: String(b.notes ?? "").replace(/[ 	]+/g, " ").trim().slice(0, 700) };
          const here = id ? all.find((w) => w.id === id) : null;
          if (id && !here) return json({ ok: false, error: "no_wine" });
          const ed = here ? here.edition : (cur.edition || (book.allWines.find((w) => w.active) || {}).edition || "");
          if (all.some((w) => w.id !== id && w.edition === ed && String(w.name).trim().toLowerCase() === name.toLowerCase())) return json({ ok: false, error: "wine_dup" });
          let w;
          if (!id) {
            w = await db.from("learn_settings").upsert({ key: "wine_extra", val: cur.extra.concat({ id: "x-" + crypto.randomUUID().slice(0, 8), edition: ed, active: false, ...fields }), by: who, at: now });
          } else if (id.startsWith("x-")) {
            w = await db.from("learn_settings").upsert({ key: "wine_extra", val: cur.extra.map((x) => (x.id === id ? { ...x, ...fields } : x)), by: who, at: now });
          } else {
            w = await db.from("learn_settings").upsert({ key: "wine_edit", val: { ...cur.edit, [id]: fields }, by: who, at: now });
          }
          if (w.error) return json({ ok: false, error: "db" }, 500);
          await resetWine();
        }
      }
      if (action === "wine_set") {
        const cur = await wineSet(db);
        const now = new Date().toISOString();
        if (typeof b.edition === "string" && b.edition !== (cur.edition || activeEd)) {
          if (!eds.includes(b.edition)) return json({ ok: false, error: "no_edition" });
          const w = await db.from("learn_settings").upsert({ key: "wine_edition", val: b.edition, by: who, at: now });
          if (w.error) return json({ ok: false, error: "db" }, 500);
          // a different list is new content: it has to be checked again before the team sees it
          const t = TOPICS.find((x) => x.key === "wine");
          if (t && t.status !== "draft") { await db.from("learn_topics").update({ status: "draft", checked_by: null, checked_at: null, approved_by: null, approved_at: null }).eq("key", "wine"); t.status = "draft"; reset = true; }
        }
        if (Array.isArray(b.off)) {
          const ids = new Set(mergedWines(book, await wineSet(db)).map((w) => w.id));
          const off = b.off.map(String).filter((id: string) => ids.has(id));
          const w = await db.from("learn_settings").upsert({ key: "wine_off", val: off, by: who, at: now });
          if (w.error) return json({ ok: false, error: "db" }, 500);
        }
        CACHE = null;
      }
      const set = await wineSet(db);
      const ed = set.edition || activeEd;
      const inTest = testWines(book, set);
      const all = mergedWines(book, set);
      const pairCount = (id: string) => book.data.pairings.filter((p: Row) => p.wine_id === id).length;
      let can = false;
      const menu = book.menus.find((m) => m.running && /a la carte/i.test(String(m.name))) || runningMenu(book);
      if (set.qs.length) can = true;
      else if (menu) { try { can = inTest.length >= 8 && buildTopic(scoped(book, menu.id, set), "wine", 1).length === QUESTIONS_PER_TEST; } catch (_e) { can = false; } }
      const wt = TOPICS.find((x) => x.key === "wine");
      return json({ ok: true, by: who, edition: ed, editions: eds.map((e) => ({ edition: e, n: all.filter((w) => w.edition === e).length, active: book.allWines.some((w) => w.edition === e && w.active) })),
        status: wt ? wt.status : "draft", reset, can_build: can, in_test: inTest.length, off: set.off,
        wines: all.filter((w) => w.edition === ed).map((w) => ({ id: w.id, name: w.name, style: w.style, region: w.region, grapes: w.grapes || "", notes: w.notes || "", pairs: pairCount(w.id), out: set.off.includes(w.id), added: String(w.id).startsWith("x-"), edited: !!set.edit[w.id] })) });
    }

    // ----------------------------------------------------------------- managers: who has passed what, scores and times
    if (action === "board") {
      const au = await appUser(db, b.jwt);
      const mn = au ? null : await masterName(db, emp);
      if ((!au || !au.manager) && !mn) return json({ ok: false, error: "not_manager" }, 403);
      const [sf, at, need, sts] = await Promise.all([
        db.from("foh_staff").select("name,emp_id,role,section").eq("active", true).order("name"),
        db.from("learn_attempts").select("emp_id,topic,started_at,finished_at,score,passed,total_ms").order("started_at").limit(5000),
        assigned(db),
        studiesOf(db),
      ]);
      const live = TOPICS.filter(open);
      const ws = await wineSet(db);
      const sk = live.some((t) => t.key === "sops") ? await sopBook(db) : null;
      const rows = (sf.data || []).map((s: Row) => {
        const id = s.emp_id == null ? "" : String(s.emp_id).trim();
        const g = sk && id ? sopGrp(sk, id, s.section, s.role) : null;
        const mine = id ? (at.data || []).filter((a: Row) => same(a.emp_id, id)) : [];
        const myStudy = id ? sts.filter((x: Row) => same(x.emp_id, id)) : [];
        return { name: s.name, role: s.role, emp: id || null, floor: onFloor(String(s.role ?? "")),
          topics: live.map((t) => ({ key: t.key, required: !!id && need.has(id + "|" + t.key), ...(t.key === "sops" && !g ? { na: true } : {}), ...sizing(t.key, ws, sk ? sopSize(sk, g) : SOP_N), ...stateOf(t, mine), ...statsOf(t.key, mine), ...triesOf(t, mine, myStudy) })) };
      }).filter((r: Row) => r.floor || r.topics.some((t: Row) => t.required || t.state !== "not_yet" || t.open));
      return json({ ok: true, by: au ? au.name : mn, can_assign: !!au?.manager, topics: live.map((t) => ({ key: t.key, name: t.name })), rows, waiting: TOPICS.filter((t) => t.built && !open(t)).map((t) => ({ key: t.key, name: t.name, status: t.status })) });
    }

    // ----------------------------------------------------------------- managers: one person's tries, one try's questions,
    // and the questions the team gets wrong most (16 Nov 2026). Read only; a master code may look, like the board.
    if (action === "person" || action === "attempt" || action === "missed") {
      const au = await appUser(db, b.jwt);
      const mn = au ? null : await masterName(db, emp);
      if ((!au || !au.manager) && !mn) return json({ ok: false, error: "not_manager" }, 403);
      const tries = (a: Row) => { const n = Array.isArray(a.qs) ? a.qs.length : 0; return { id: a.id, topic: a.topic, at: a.started_at, finished: !!a.finished_at, left: left(a), score: a.score ?? 0, n, need: passMark(n), passed: !!a.passed, ms: a.total_ms || 0, away: a.away || 0 }; };

      if (action === "person") {
        const who = String(b.who ?? "").trim(); if (!who) return json({ ok: false, error: "no_emp" });
        const sf = await db.from("foh_staff").select("name,emp_id,role").in("emp_id", idForms(who)).limit(1);
        const s = ((sf.data && sf.data[0]) || undefined) as Row | undefined; if (!s) return json({ ok: false, error: "no_emp" });
        const id = String(s.emp_id).trim();
        const [at, need] = await Promise.all([
          db.from("learn_attempts").select("id,topic,started_at,finished_at,score,passed,total_ms,away,qs").in("emp_id", idForms(id)).order("started_at").limit(500),
          assigned(db, id),
        ]);
        const all: Row[] = at.data || [];
        return json({ ok: true, name: s.name, role: s.role, emp: id,
          topics: TOPICS.filter(open).map((t) => ({ key: t.key, name: t.name, required: need.has(id + "|" + t.key), ...stateOf(t, all), ...statsOf(t.key, all) })),
          tries: all.map(tries) });
      }

      if (action === "attempt") {
        const got = await db.from("learn_attempts").select("*").eq("id", String(b.attempt ?? "")).limit(1);
        const a = ((got.data && got.data[0]) || undefined) as Row | undefined; if (!a) return json({ ok: false, error: "no_attempt" });
        const ans: Row[] = Array.isArray(a.answers) ? a.answers : [];
        return json({ ok: true, ...tries(a), name: a.name, answered: ans.length, review: review(a.qs, ans).slice(0, a.finished_at && !left(a) ? a.qs.length : ans.length) });
      }

      // most-missed: the latest 600 finished tries, grouped by the question's own words
      const at = await db.from("learn_attempts").select("topic,qs,answers,finished_at,passed,total_ms").not("finished_at", "is", null).order("started_at", { ascending: false }).limit(600);
      const tally = new Map<string, { topic: string; text: string; asked: number; wrong: number }>();
      for (const a of (at.data || []) as Row[]) {
        if (left(a) || !Array.isArray(a.qs)) continue;
        (a.qs as Q[]).forEach((q, i) => {
          const an = (a.answers || [])[i]; const k = a.topic + "|" + q.text;
          const e = tally.get(k) || { topic: a.topic, text: q.text, asked: 0, wrong: 0 };
          e.asked++; if (!an || an.out || !isRight(q, an.pick)) e.wrong++;
          tally.set(k, e);
        });
      }
      return json({ ok: true, topics: TOPICS.filter(open).map((t) => ({ key: t.key, name: t.name,
        qs: [...tally.values()].filter((e) => e.topic === t.key && e.asked >= 3 && e.wrong > 0).sort((x, y) => y.wrong - x.wrong || y.wrong / y.asked - x.wrong / x.asked).slice(0, 5) })) });
    }

    // ----------------------------------------------------------------- managers: make a topic compulsory for people (or not)
    if (action === "assign") {
      const au = await appUser(db, b.jwt);
      if (!au || !au.manager) return json({ ok: false, error: "not_manager" }, 403);   // a master code only reads
      const t = topicOf(b.topic); if (!t || !open(t)) return json({ ok: false, error: "no_topic" });
      const want = (Array.isArray(b.who) ? b.who : [b.who]).map((x: unknown) => String(x ?? "").trim()).filter(Boolean).slice(0, 300);
      if (!want.length) return json({ ok: false, error: "no_emp" });
      const sf = await db.from("foh_staff").select("emp_id,role,section").in("emp_id", want);
      const sk = t.key === "sops" && b.on ? await sopBook(db) : null;
      const ids = [...new Set((sf.data || []).filter((r: Row) => !sk || sopGrp(sk, r.emp_id, r.section, r.role)).map((r: Row) => String(r.emp_id).trim()))];
      if (!ids.length) return json({ ok: false, error: "no_emp" });
      const now = new Date().toISOString();
      const up = await db.from("learn_required").upsert(ids.map((id) => ({ emp_id: id, topic: t.key, required: !!b.on, by: au.name, at: now })), { onConflict: "emp_id,topic" });
      if (up.error) { console.log("learn assign", up.error.message); return json({ ok: false, error: "db" }, 500); }
      return json({ ok: true, n: ids.length, on: !!b.on });
    }

    // ----------------------------------------------------------------- staff taking a test
    const st = await fohStaff(db, emp);
    if (!st) return json({ ok: false, error: "no_emp" });

    if (action === "resume") {
      const o = await db.from("learn_attempts").select("*").in("emp_id", idForms(st.id)).is("finished_at", null).order("started_at", { ascending: false }).limit(1);
      const at: Row | undefined = o.data && o.data[0]; if (!at) return json({ ok: true, resumed: false });
      const t = topicOf(at.topic); if (!t) return json({ ok: true, resumed: false });
      return json(frame(at, t, true));
    }

    if (action === "start") {
      const o = await db.from("learn_attempts").select("*").in("emp_id", idForms(st.id)).is("finished_at", null).order("started_at", { ascending: false }).limit(1);
      const cur: Row | undefined = o.data && o.data[0];
      if (cur) { const t0 = topicOf(cur.topic); if (t0) return json(frame(cur, t0, true)); }
      const t = topicOf(b.topic); if (!t) return json({ ok: false, error: "no_topic" });
      if (!open(t)) return json({ ok: false, error: "coming_soon" });   // nothing unchecked reaches the team
      {
        if ((await triesNow(db, st.id, t)).locked) return json({ ok: false, error: "study_first", topic: t.key });
      }
      if (t.key === "sops") {
        const sk = await sopBook(db); const g = sopGrp(sk, st.id, st.section, st.role);
        if (!g) return json({ ok: false, error: "no_sop_list" });
        const qs = sopTopic(sk.pools[g], Math.floor(Math.random() * 4294967295), SOP_N);
        if (!qs.length || qs.length !== sopSize(sk, g)) return json({ ok: false, error: "not_ready" });
        const ins = await db.from("learn_attempts").insert({ emp_id: st.id || emp, name: st.name, role: st.role, topic: t.key, qs }).select("*").single();
        if (ins.error) { console.log("learn insert", ins.error.message); return json({ ok: false, error: "db" }, 500); }
        return json(frame(ins.data, t, false));
      }
      const book = await foodData();
      const menu = book.menus.find((m) => m.running && /a la carte/i.test(String(m.name))) || runningMenu(book);
      if (!menu) return json({ ok: false, error: "not_ready" });
      const set = await wineSet(db);
      const fixed = t.key === "wine" && set.qs.length > 0;
      const data = scoped(book, menu.id, set);
      if (!fixed && (data.dishes.length < 25 || data.wines.length < 8)) return json({ ok: false, error: "not_ready" });
      const qs = testQs(book, menu.id, set, t.key, Math.floor(Math.random() * 4294967295));
      if (qs.length !== (fixed ? set.qs.length : QUESTIONS_PER_TEST)) return json({ ok: false, error: "not_ready" });
      const ins = await db.from("learn_attempts").insert({ emp_id: st.id || emp, name: st.name, role: st.role, topic: t.key, qs }).select("*").single();
      if (ins.error) { console.log("learn insert", ins.error.message); return json({ ok: false, error: "db" }, 500); }
      return json(frame(ins.data, t, false));
    }

    if (action === "answer") {
      const got = await db.from("learn_attempts").select("*").eq("id", String(b.attempt ?? "")).limit(1);
      const at = ((got.data && got.data[0]) || undefined) as Row | undefined;
      if (!at || !same(at.emp_id, emp)) return json({ ok: false, error: "no_attempt" });
      if (at.finished_at) return json({ ok: false, error: "finished" });
      if (b.idx !== undefined && Number(b.idx) !== at.cur) return json({ ok: false, error: "stale" });
      const t = topicOf(at.topic)!;
      const qs: Q[] = at.qs; const i: number = at.cur; const q = qs[i];
      const ms = Date.now() - new Date(at.sent_at).getTime();
      const out = ms > q.secs * 1000 + GRACE_MS;
      const entry = { pick: out ? null : (b.pick ?? null), ms: Math.min(ms, q.secs * 1000), out, away: Math.min(20, Math.max(0, parseInt(b.away, 10) || 0)) };
      const ans = (at.answers as Row[]).concat(entry);
      if (i + 1 < qs.length) {
        const up = await db.from("learn_attempts").update({ answers: ans, cur: i + 1, sent_at: new Date().toISOString() }).eq("id", at.id).eq("cur", i).select("*");
        if (up.error || !up.data || !up.data[0]) return json({ ok: false, error: "stale" });
        return json({ ...frame(up.data[0], t, false), prev: { out } });
      }
      const m = mark(qs, ans);
      const up = await db.from("learn_attempts").update({ answers: ans, cur: qs.length, finished_at: new Date().toISOString(), score: m.score, passed: m.passed, total_ms: m.total_ms, away: m.away }).eq("id", at.id).eq("cur", i).select("id");
      if (up.error || !up.data || !up.data[0]) return json({ ok: false, error: "stale" });
      return json({ ok: true, done: true, prev: { out }, result: { ...resultOf(at, t, m, ans), ...(await triesNow(db, st.id, t)) } });
    }

    if (action === "result") {
      const got = await db.from("learn_attempts").select("*").eq("id", String(b.attempt ?? "")).limit(1);
      const at = ((got.data && got.data[0]) || undefined) as Row | undefined;
      if (!at || !same(at.emp_id, emp)) return json({ ok: false, error: "no_attempt" });
      if (!at.finished_at) return json({ ok: false, error: "not_finished" });
      return json({ ok: true, result: { ...resultOf(at, topicOf(at.topic)!, mark(at.qs, at.answers), at.answers), ...(await triesNow(db, st.id, topicOf(at.topic)!)) } });
    }

    // ----------------------------------------------------------------- go through the whole topic again (unlocks 3 more tries)
    if (action === "study") {
      const t = topicOf(b.topic); if (!t) return json({ ok: false, error: "no_topic" });
      if (!open(t)) return json({ ok: false, error: "coming_soon" });
      let cards: Row[] = []; let menuName = "";
      if (t.key === "sops") {
        // one card per page of the person's own list: the lines of the SOP its questions are about
        const sk = await sopBook(db); const g = sopGrp(sk, st.id, st.section, st.role);
        if (!g) return json({ ok: false, error: "no_sop_list" });
        cards = sk.pools[g].slice().sort((x, y) => String(x.folder).localeCompare(String(y.folder)) || x.title.localeCompare(y.title)).map((d) => ({ title: d.title, sub: SOP_FOLDER[d.folder] || "",
          parts: (d.questions as any[]).filter(sopOk).map((q) => [String(q[0]), String(q[2] ?? "").trim() || String(q[1][0])]) }));
        menuName = sopGrpName(g);
      } else {
        const book = await foodData();
        const menu = book.menus.find((m) => m.running && /a la carte/i.test(String(m.name))) || runningMenu(book);
        if (!menu) return json({ ok: false, error: "not_ready" });
        cards = studyCards(book, menu.id, await wineSet(db), t.key); menuName = menu.name;
      }
      if (!cards.length) return json({ ok: false, error: "not_ready" });
      // one walk-through at a time: an open one (same topic, same number of cards, not stale) carries on
      const o = await db.from("learn_study").select("*").in("emp_id", idForms(st.id)).eq("topic", t.key).is("finished_at", null).order("started_at", { ascending: false }).limit(1);
      let row: Row | undefined = o.data && o.data[0];
      if (!row || row.items !== cards.length || Date.now() - ms0(row.started_at) > STUDY_STALE_MS) {
        const ins = await db.from("learn_study").insert({ emp_id: st.id || emp, name: st.name, topic: t.key, items: cards.length }).select("*").single();
        if (ins.error) { console.log("learn study insert", ins.error.message); return json({ ok: false, error: "db" }, 500); }
        row = ins.data;
      }
      return json({ ok: true, study: row!.id, topic: t.key, topic_name: t.name, menu: menuName, min_ms: STUDY_MS, cards });
    }
    if (action === "study_done") {
      const got = await db.from("learn_study").select("*").eq("id", String(b.study ?? "")).limit(1);
      const row = ((got.data && got.data[0]) || undefined) as Row | undefined;
      if (!row || !same(row.emp_id, emp)) return json({ ok: false, error: "no_study" });
      if (!row.finished_at) {
        // the server's clock: every card had to be on screen for its few seconds
        if (Date.now() - ms0(row.started_at) < row.items * STUDY_MS * 0.9) return json({ ok: false, error: "too_fast" });
        const up = await db.from("learn_study").update({ finished_at: new Date().toISOString() }).eq("id", row.id).is("finished_at", null).select("id");
        if (up.error) return json({ ok: false, error: "db" }, 500);
      }
      const tt = topicOf(row.topic);
      return json({ ok: true, topic: row.topic, ...(tt ? await triesNow(db, st.id, tt) : { tries_left: MAX_TRIES, locked: false }) });
    }

    if (action === "abandon") {
      const got = await db.from("learn_attempts").select("id,emp_id,finished_at").eq("id", String(b.attempt ?? "")).limit(1);
      const at = ((got.data && got.data[0]) || undefined) as Row | undefined;
      if (!at || !same(at.emp_id, emp) || at.finished_at) return json({ ok: false, error: "no_attempt" });
      await db.from("learn_attempts").update({ finished_at: new Date().toISOString(), score: 0, passed: false, total_ms: 0 }).eq("id", at.id);
      return json({ ok: true });
    }
    return json({ ok: false, error: "action" }, 400);
  } catch (e) {
    console.log("learn error", String(e));
    return json({ ok: false, error: "error" }, 500);
  }
});
