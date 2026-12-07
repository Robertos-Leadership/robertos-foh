// inc-sim — Staff incentives: the daily Simphony read lands here (7 Dec 2026).
// The scheduled task "Staff incentives — Simphony daily read" opens Simphony in Francesco's Chrome, reads report 220
// (Employee Sales Mix, Add On Tax) and its drilldown 222 per employee for each missing business day, and POSTs each day
// here from the Simphony page. Nothing is saved unless the day adds up: items = each person's total, people = the day's
// total, and the day's total = Simphony Daily Operations "Net Sales". A secret (sha256 in inc_sim_cfg) guards writes.
//   state  -> {start_day, read:[days], missing:[days], read_up_to}
//   day    -> {day, ops_net, emps:[{id,name,gross,disc,net}], items:[[empId,major,family,item,qty,gross,disc,net]]}
//   run    -> {outcome, days_read, note}   (the task logs every attempt, signed-out ones too)
import { createClient } from "https://esm.sh/@supabase/supabase-js@2";

const CORS = {
  "Access-Control-Allow-Origin": "*",
  "Access-Control-Allow-Headers": "authorization, x-client-info, apikey, content-type, x-inc-secret",
  "Access-Control-Allow-Methods": "POST, OPTIONS",
};
const json = (b: unknown, s = 200) => new Response(JSON.stringify(b), { status: s, headers: { ...CORS, "Content-Type": "application/json" } });
type Row = Record<string, any>;
const r2 = (n: number) => Math.round(n * 100) / 100;
const TOL = 0.05;

async function sha256(s: string) {
  const d = await crypto.subtle.digest("SHA-256", new TextEncoder().encode(s));
  return [...new Uint8Array(d)].map((b) => b.toString(16).padStart(2, "0")).join("");
}
// business days are Dubai dates; the last one that can be complete is yesterday in Dubai
function dubaiYesterday(): string {
  const d = new Date(Date.now() + 4 * 3600 * 1000 - 24 * 3600 * 1000);
  return d.toISOString().slice(0, 10);
}
function daysBetween(a: string, b: string): string[] {
  const out: string[] = []; const d = new Date(a + "T00:00:00Z"); const e = new Date(b + "T00:00:00Z");
  while (d <= e) { out.push(d.toISOString().slice(0, 10)); d.setUTCDate(d.getUTCDate() + 1); }
  return out;
}
const isDay = (s: unknown) => typeof s === "string" && /^\d{4}-\d{2}-\d{2}$/.test(s);
const num = (x: unknown) => { const n = Number(x); return Number.isFinite(n) ? n : NaN; };

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "method" }, 405);
  const db = createClient(Deno.env.get("SUPABASE_URL")!, Deno.env.get("SUPABASE_SERVICE_ROLE_KEY")!);
  let b: Row; try { b = await req.json(); } catch { return json({ ok: false, error: "json" }, 400); }

  const cfg = await db.from("inc_sim_cfg").select("key,val");
  const C: Row = {}; (cfg.data || []).forEach((r: Row) => (C[r.key] = r.val));
  const secret = String(req.headers.get("x-inc-secret") || b.secret || "");
  if (!C.ingest_sha256 || !secret || (await sha256(secret)) !== C.ingest_sha256) return json({ ok: false, error: "secret" }, 403);
  const start = C.start_day || "2026-12-01";

  if (b.action === "state") {
    const last = dubaiYesterday();
    const got = await db.from("inc_sim_days").select("day").eq("status", "read").gte("day", start);
    const read = new Set((got.data || []).map((r: Row) => String(r.day)));
    const all = last >= start ? daysBetween(start, last) : [];
    const missing = all.filter((d) => !read.has(d));
    let upTo: string | null = null; for (const d of all) { if (read.has(d)) upTo = d; else break; }   // every day up to here is in
    return json({ ok: true, start_day: start, last_possible: last, read: [...read].sort(), missing, read_up_to: upTo });
  }

  if (b.action === "run") {
    const outcome = String(b.outcome || "").slice(0, 40);
    if (!outcome) return json({ ok: false, error: "outcome" }, 400);
    const st = await db.from("inc_sim_days").select("day").eq("status", "read").gte("day", start).order("day");
    const read = new Set((st.data || []).map((r: Row) => String(r.day)));
    let upTo: string | null = null; for (const d of daysBetween(start, dubaiYesterday())) { if (read.has(d)) upTo = d; else break; }
    const ins = await db.from("inc_sim_runs").insert({ outcome, days_read: Math.max(0, Math.floor(num(b.days_read) || 0)), read_up_to: upTo, note: b.note ? String(b.note).slice(0, 500) : null }).select("id,read_up_to");
    if (ins.error) return json({ ok: false, error: "db", msg: ins.error.message }, 500);
    return json({ ok: true, read_up_to: upTo });
  }

  if (b.action === "day") {
    const day = b.day;
    if (!isDay(day) || day < start || day > dubaiYesterday()) return json({ ok: false, error: "day" }, 400);
    const emps: Row[] = Array.isArray(b.emps) ? b.emps : [];
    const items: unknown[][] = Array.isArray(b.items) ? b.items : [];
    const opsNet = num(b.ops_net);
    if (!Number.isFinite(opsNet)) return json({ ok: false, error: "ops_net" }, 400);
    for (const e of emps) if (!e.id || !e.name || ![e.gross, e.disc, e.net].every((x) => Number.isFinite(num(x)))) return json({ ok: false, error: "emp_row" }, 400);
    for (const it of items) if (!Array.isArray(it) || it.length !== 8 || !it[0] || !it[3] || ![4, 5, 6, 7].every((i) => Number.isFinite(num(it[i])))) return json({ ok: false, error: "item_row" }, 400);

    // 1) every person's items add up to that person's total
    const bad: string[] = [];
    for (const e of emps) {
      const mine = items.filter((it) => String(it[0]) === String(e.id));
      const s = mine.reduce((a, it) => a + num(it[7]), 0);
      if (Math.abs(s - num(e.net)) > TOL) bad.push(`${e.name}: items ${r2(s)} vs total ${r2(num(e.net))}`);
    }
    // 2) the people add up to the day, and the day = Daily Operations Net Sales
    const dayNet = emps.reduce((a, e) => a + num(e.net), 0);
    if (Math.abs(dayNet - opsNet) > TOL) bad.push(`people ${r2(dayNet)} vs Daily Operations ${r2(opsNet)}`);
    if (bad.length) return json({ ok: false, error: "does_not_add_up", detail: bad.slice(0, 10) }, 422);

    // 3) the closing-report figure, stored next to it (not a gate: it is typed by a person)
    const rd = await db.from("rev_daily").select("net_actual").eq("service_date", day).maybeSingle();
    const revNet = rd.data && rd.data.net_actual != null ? num(rd.data.net_actual) : null;

    // merge rows that share a key (the same item name can appear twice in one family)
    const merged = new Map<string, Row>();
    for (const it of items) {
      const k = [it[0], it[1] ?? "", it[2] ?? "", it[3]].map(String).join("\u0001");
      const m = merged.get(k) || { day, sim_emp_id: String(it[0]), major: String(it[1] ?? ""), family: String(it[2] ?? ""), item: String(it[3]), qty: 0, gross: 0, disc: 0, net: 0 };
      m.qty += num(it[4]); m.gross += num(it[5]); m.disc += num(it[6]); m.net += num(it[7]);
      merged.set(k, m);
    }
    const rows = [...merged.values()].map((m) => ({ ...m, qty: r2(m.qty), gross: r2(m.gross), disc: r2(m.disc), net: r2(m.net) }));
    for (let i = 0; i < rows.length; i += 500) {
      const up = await db.from("inc_sim_items").upsert(rows.slice(i, i + 500), { onConflict: "day,sim_emp_id,major,family,item" });
      if (up.error) return json({ ok: false, error: "db", msg: up.error.message }, 500);
    }
    // people: keep the Simphony name, never touch a manager's link
    const known = await db.from("inc_sim_emp").select("sim_emp_id,first_seen,last_seen").in("sim_emp_id", emps.map((e) => String(e.id)));
    const K = new Map((known.data || []).map((r: Row) => [String(r.sim_emp_id), r]));
    const ppl = emps.map((e) => { const k = K.get(String(e.id)); return { sim_emp_id: String(e.id), sim_name: String(e.name).trim(),
      first_seen: k && k.first_seen && k.first_seen < day ? k.first_seen : day, last_seen: k && k.last_seen && k.last_seen > day ? k.last_seen : day }; });
    if (ppl.length) { const up = await db.from("inc_sim_emp").upsert(ppl, { onConflict: "sim_emp_id" }); if (up.error) return json({ ok: false, error: "db", msg: up.error.message }, 500); }

    const tot = { gross: r2(emps.reduce((a, e) => a + num(e.gross), 0)), disc: r2(emps.reduce((a, e) => a + num(e.disc), 0)), net: r2(dayNet) };
    const dd = await db.from("inc_sim_days").upsert({ day, status: "read", read_at: new Date().toISOString(), total_gross: tot.gross, total_disc: tot.disc, total_net: tot.net,
      rev_daily_net: revNet, reconciled: true, employees: emps.length, item_rows: rows.length,
      note: revNet != null && Math.abs(revNet - dayNet) > 1 ? `closing report says ${r2(revNet)}` : null }, { onConflict: "day" }).select("day,total_net,employees,item_rows");
    if (dd.error) return json({ ok: false, error: "db", msg: dd.error.message }, 500);
    return json({ ok: true, saved: dd.data && dd.data[0], rev_daily_net: revNet });
  }

  return json({ ok: false, error: "action" }, 400);
});
