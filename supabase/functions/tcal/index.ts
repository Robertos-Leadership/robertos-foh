// tcal — FOH Training calendar (30 Nov 2026), from Alessandro Longhi's Send feedback idea (inbox b5d2fd17):
// "upload all the training calendar for each month and also upload the attendances for each training".
// Each month holds its calendar (photos / PDFs) and its trainings; each training holds its attendance
// (signed sheets as photos / PDFs, and the names ticked from the FOH staff list).
//   everyone on the FOH staff list (Employee ID), any app login:   me | month
//   managers (Management-section Employee ID, a manager's app login, or a master code):
//                     staff | upload_url | add_file | training_add | training_edit | attend | remove
//   1212 only, and only for the test months 2099-xx:                purge
// Files live in the private bucket `training-calendar`; the page only ever gets short-lived signed links.
// Nothing is hard-deleted from the app: remove sets removed_at, remove with back:true clears it.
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
const BUCKET = "training-calendar";
const VENUE = "robertos-difc";
const MAX_BYTES = 20 * 1024 * 1024;
const LINK_S = 3600;

// ---- who is asking (same rules as the SOPs: sop/index.ts) -------------------------------------------------------
const same = (a: unknown, raw: string) => {
  const s = String(a ?? "").trim(); if (!s) return false; if (s === raw) return true;
  const x = parseInt(s, 10), y = parseInt(raw, 10); return !isNaN(x) && !isNaN(y) && x === y;
};
async function fohStaff(db: DB, raw: string): Promise<Row | null> {
  raw = String(raw ?? "").trim(); if (!raw) return null;
  const f = await db.from("foh_staff").select("name,emp_id,role,section,end_date").eq("active", true);
  const hit = (f.data || []).find((s: Row) => same(s.emp_id, raw) && !s.end_date);
  return hit ? { name: String(hit.name), emp: String(hit.emp_id), role: String(hit.role ?? ""), section: String(hit.section ?? "") } : null;
}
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
  return { name: String(row.name || email), manager: !!row.is_admin || /manager/i.test(title) };
}
// An Employee ID wins over the app login: the person typed it on purpose.
async function who(db: DB, b: Row): Promise<Row | null> {
  const emp = String(b.emp ?? "").trim();
  if (emp) {
    const s = await fohStaff(db, emp);
    if (s) return { name: s.name, emp: s.emp, manage: /management/i.test(s.section), master: false };
    const m = await masterName(db, emp);
    if (m) return { name: m, emp: "", manage: true, master: emp === "1212" };
    return null;
  }
  const a = await appUser(db, b.jwt);
  return a ? { name: a.name, emp: "", manage: a.manager, master: false } : null;
}

// ---- dates -----------------------------------------------------------------------------------------------------------
const dubaiMonth = () => new Date(Date.now() + 4 * 3600000).toISOString().slice(0, 7);
const okMonth = (m: unknown) => typeof m === "string" && /^\d{4}-(0[1-9]|1[0-2])$/.test(m);
const okDay = (d: unknown, m: string) => d === null || d === "" || (typeof d === "string" && /^\d{4}-\d{2}-\d{2}$/.test(d) && d.slice(0, 7) === m && !isNaN(Date.parse(d + "T00:00:00Z")));
const okMime = (t: unknown) => typeof t === "string" && (/^image\/(jpeg|png|webp|heic|heif)$/.test(t) || t === "application/pdf");
const extOf = (t: string) => t === "application/pdf" ? "pdf" : t.split("/")[1].replace("jpeg", "jpg");
const PATH_RE = /^\d{4}-\d{2}\/(calendar|attendance)\/[0-9a-f-]{36}\.(jpg|png|webp|heic|heif|pdf)$/;
const isUuid = (s: unknown) => typeof s === "string" && /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i.test(s);

async function signAll(db: DB, files: Row[]): Promise<Record<string, string>> {
  const out: Record<string, string> = {}; if (!files.length) return out;
  const r = await db.storage.from(BUCKET).createSignedUrls(files.map((f) => f.path), LINK_S);
  (r.data || []).forEach((x: Row) => { if (x.path && x.signedUrl) out[x.path] = x.signedUrl; });
  return out;
}
const fileOut = (f: Row, links: Record<string, string>) => ({ id: f.id, name: f.name, mime: f.mime, bytes: f.bytes, by: f.by, at: f.at, url: links[f.path] || null, removed: !!f.removed_at });

// ---- the handler -----------------------------------------------------------------------------------------------------
Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  let b: Row = {};
  try { b = await req.json(); } catch { return json({ ok: false, error: "body" }, 400); }
  const db = sb();
  const action = String(b.action ?? "");
  try {
    const me = await who(db, b);
    if (!me) return json({ ok: false, error: String(b.emp ?? "").trim() ? "no_emp" : "no_login" }, 403);

    if (action === "me") {
      // which months have anything, so the page can say so on the month picker
      const t = await db.from("tc_trainings").select("month").eq("venue_id", VENUE).is("removed_at", null);
      const f = await db.from("tc_files").select("month").eq("venue_id", VENUE).eq("kind", "calendar").is("removed_at", null);
      const months: Record<string, Row> = {};
      (t.data || []).forEach((r: Row) => { (months[r.month] ||= { month: r.month, trainings: 0, calendars: 0 }).trainings++; });
      (f.data || []).forEach((r: Row) => { (months[r.month] ||= { month: r.month, trainings: 0, calendars: 0 }).calendars++; });
      const list = Object.values(months).filter((m) => !m.month.startsWith("2099") || me.manage).sort((a, c) => a.month < c.month ? 1 : -1);
      return json({ ok: true, name: me.name, emp: me.emp, manage: me.manage, today: dubaiMonth(), months: list });
    }

    if (action === "month") {
      const m = b.month; if (!okMonth(m)) return json({ ok: false, error: "bad_month" }, 400);
      const [t, f] = await Promise.all([
        db.from("tc_trainings").select("*").eq("venue_id", VENUE).eq("month", m).order("day", { ascending: true, nullsFirst: false }).order("at"),
        db.from("tc_files").select("*").eq("venue_id", VENUE).eq("month", m).order("at"),
      ]);
      if (t.error || f.error) return json({ ok: false, error: "read" }, 500);
      const keep = (r: Row) => me.manage || !r.removed_at;          // the team never sees removed items; managers can put them back
      const trs = (t.data || []).filter(keep), fls = (f.data || []).filter(keep);
      const links = await signAll(db, fls.filter((x) => !x.removed_at));
      const calendars = fls.filter((x) => x.kind === "calendar").map((x) => fileOut(x, links));
      const trainings = trs.map((r) => {
        const att: Row[] = Array.isArray(r.attended) ? r.attended : [];
        return {
          id: r.id, day: r.day, title: r.title, by: r.by, at: r.at, removed: !!r.removed_at,
          attended: me.manage ? att : [], count: att.length,
          mine: !!me.emp && att.some((a) => same(a.emp, me.emp)),
          files: fls.filter((x) => x.kind === "attendance" && x.training_id === r.id).map((x) => fileOut(x, links)),
        };
      });
      return json({ ok: true, month: m, calendars, trainings });
    }

    // ------------------------------------------------------------------ everything below changes something
    if (!me.manage) return json({ ok: false, error: "not_manager" }, 403);

    if (action === "staff") {
      const r = await db.from("foh_staff").select("name,emp_id,section,end_date").eq("active", true).order("name");
      const list = (r.data || []).filter((s: Row) => !s.end_date && s.name).map((s: Row) => ({ name: s.name, emp: s.emp_id ? String(s.emp_id) : "", section: s.section || "" }));
      return json({ ok: true, staff: list });
    }

    if (action === "upload_url") {
      const m = b.month, kind = b.kind, mime = b.mime, bytes = Number(b.bytes) || 0;
      if (!okMonth(m) || !["calendar", "attendance"].includes(kind)) return json({ ok: false, error: "bad" }, 400);
      if (!okMime(mime)) return json({ ok: false, error: "bad_type" }, 400);
      if (bytes <= 0 || bytes > MAX_BYTES) return json({ ok: false, error: "too_big" }, 400);
      const path = `${m}/${kind}/${crypto.randomUUID()}.${extOf(mime)}`;
      const r = await db.storage.from(BUCKET).createSignedUploadUrl(path);
      if (r.error || !r.data) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true, path, url: r.data.signedUrl });
    }

    if (action === "add_file") {
      const m = b.month, kind = b.kind, path = String(b.path ?? "");
      if (!okMonth(m) || !["calendar", "attendance"].includes(kind) || !PATH_RE.test(path) || !path.startsWith(`${m}/${kind}/`)) return json({ ok: false, error: "bad" }, 400);
      let tid: string | null = null;
      if (kind === "attendance") {
        if (!isUuid(b.training_id)) return json({ ok: false, error: "bad" }, 400);
        const t = await db.from("tc_trainings").select("id,month").eq("id", b.training_id).maybeSingle();
        if (!t.data || t.data.month !== m) return json({ ok: false, error: "no_training" }, 404);
        tid = t.data.id;
      }
      // the file must really be there before the list says it is
      const chk = await db.storage.from(BUCKET).createSignedUrl(path, 60);
      if (chk.error || !chk.data) return json({ ok: false, error: "no_file" }, 409);
      const name = String(b.name ?? "").slice(0, 160) || null;
      const ins = await db.from("tc_files").insert({ venue_id: VENUE, month: m, kind, training_id: tid, path, name, mime: okMime(b.mime) ? b.mime : null, bytes: Number(b.bytes) || null, by: me.name }).select("id").single();
      if (ins.error) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true, id: ins.data.id });
    }

    if (action === "training_add" || action === "training_edit") {
      const title = String(b.title ?? "").trim().slice(0, 160);
      if (!title) return json({ ok: false, error: "no_title" }, 400);
      if (action === "training_add") {
        const m = b.month; if (!okMonth(m)) return json({ ok: false, error: "bad_month" }, 400);
        if (!okDay(b.day ?? "", m)) return json({ ok: false, error: "bad_day" }, 400);
        const ins = await db.from("tc_trainings").insert({ venue_id: VENUE, month: m, day: b.day || null, title, by: me.name }).select("id").single();
        if (ins.error) return json({ ok: false, error: "save" }, 500);
        return json({ ok: true, id: ins.data.id });
      }
      if (!isUuid(b.id)) return json({ ok: false, error: "bad" }, 400);
      const cur = await db.from("tc_trainings").select("month").eq("id", b.id).maybeSingle();
      if (!cur.data) return json({ ok: false, error: "no_training" }, 404);
      if (!okDay(b.day ?? "", cur.data.month)) return json({ ok: false, error: "bad_day" }, 400);
      const up = await db.from("tc_trainings").update({ day: b.day || null, title }).eq("id", b.id);
      if (up.error) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true });
    }

    if (action === "attend") {
      if (!isUuid(b.id) || !Array.isArray(b.emps)) return json({ ok: false, error: "bad" }, 400);
      const r = await db.from("foh_staff").select("name,emp_id,end_date").eq("active", true);
      const staff = (r.data || []).filter((s: Row) => !s.end_date && s.emp_id);
      const want = [...new Set(b.emps.map((x: unknown) => String(x ?? "").trim()).filter(Boolean))] as string[];
      const list: Row[] = [];
      for (const w of want) { const s = staff.find((x: Row) => same(x.emp_id, w)); if (!s) return json({ ok: false, error: "no_emp", emp: w }, 400); list.push({ emp: String(s.emp_id), name: s.name }); }
      list.sort((a, c) => String(a.name).localeCompare(String(c.name)));
      const up = await db.from("tc_trainings").update({ attended: list }).eq("id", b.id).select("id");
      if (up.error || !(up.data || []).length) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true, count: list.length });
    }

    if (action === "remove") {
      const table = b.what === "file" ? "tc_files" : b.what === "training" ? "tc_trainings" : "";
      if (!table || !isUuid(b.id)) return json({ ok: false, error: "bad" }, 400);
      const patch = b.back ? { removed_at: null, removed_by: null } : { removed_at: new Date().toISOString(), removed_by: me.name };
      const up = await db.from(table).update(patch).eq("id", b.id).select("id");
      if (up.error || !(up.data || []).length) return json({ ok: false, error: "save" }, 500);
      return json({ ok: true });
    }

    // test clean-up: 1212 only, and only the 2099 test months — real months can never be purged
    if (action === "purge") {
      const m = b.month;
      if (!me.master || !okMonth(m) || !String(m).startsWith("2099")) return json({ ok: false, error: "not_allowed" }, 403);
      const f = await db.from("tc_files").select("id,path").eq("month", m);
      const paths = (f.data || []).map((x: Row) => x.path);
      if (paths.length) await db.storage.from(BUCKET).remove(paths);
      await db.from("tc_files").delete().eq("month", m);
      await db.from("tc_trainings").delete().eq("month", m);
      return json({ ok: true, files: paths.length });
    }

    return json({ ok: false, error: "action" }, 400);
  } catch (e) {
    return json({ ok: false, error: "error", detail: String((e as Error)?.message ?? e) }, 500);
  }
});
