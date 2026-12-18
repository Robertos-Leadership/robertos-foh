// menus — FOH Menus (18 Dec 2026), Alessandro through Send feedback (inbox b86c8e80): every menu as a PDF the team
// can download or send to a guest. Reading needs nothing (table foh_menus, anon SELECT of active rows; bucket foh-menus
// is public). This function is the ONLY writer, and only for a Management-section Employee ID or a master code.
//   who    {code}                                   → {ok, name}
//   sign   {code, cat, name}                        → {ok, path, token}   a one-time upload slot in foh-menus
//   save   {code, cat, title, path, id?}            → {ok, id}            new menu, or a new PDF for menu `id`
//   rename {code, id, title, cat?}                  → {ok}
//   remove {code, id}                               → {ok}                off the list (active=false); nothing is deleted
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
const BUCKET = "foh-menus";
const CATS = ["alc", "bl", "wine", "drinks", "set", "other"];

// ---- who is asking (same rule as `sop`: Management section, or 1212 / a personal master code) ---------------------
const same = (a: unknown, raw: string) => {
  const s = String(a ?? "").trim(); if (!s) return false; if (s === raw) return true;
  const x = parseInt(s, 10), y = parseInt(raw, 10); return !isNaN(x) && !isNaN(y) && x === y;
};
async function manager(db: DB, raw: unknown): Promise<string | null> {
  const c = String(raw ?? "").trim(); if (!c) return null;
  if (c === "1212") return "Admin";
  // master codes first: they open every module, whoever else carries the same number
  try { const r = await db.rpc("foh_master_check", { p_code: c }); if (r && typeof r.data === "string" && r.data) return r.data; } catch (_e) { /* fall through */ }
  const f = await db.from("foh_staff").select("name,emp_id,section,end_date").eq("active", true);
  const st = (f.data || []).find((s: Row) => same(s.emp_id, c) && !s.end_date);
  return st && /management/i.test(String(st.section ?? "")) ? String(st.name) : null;
}

const slug = (s: string) => s.toLowerCase().normalize("NFD").replace(/[̀-ͯ]/g, "").replace(/\.pdf$/i, "")
  .replace(/[^a-z0-9]+/g, "-").replace(/^-+|-+$/g, "").slice(0, 50) || "menu";
const cleanTitle = (t: unknown) => String(t ?? "").replace(/\s+/g, " ").trim().slice(0, 80);

// the uploaded object really is there, and how big it is (never trust the phone for that)
async function stored(db: DB, path: string): Promise<number | null> {
  const i = path.lastIndexOf("/"); const dir = path.slice(0, i), file = path.slice(i + 1);
  const r = await db.storage.from(BUCKET).list(dir, { search: file, limit: 10 });
  const hit = (r.data || []).find((o: Row) => o.name === file);
  if (!hit) return null;
  const n = Number(hit.metadata?.size ?? hit.metadata?.contentLength ?? 0);
  return n > 0 ? n : null;
}

Deno.serve(async (req) => {
  if (req.method === "OPTIONS") return new Response("ok", { headers: CORS });
  if (req.method !== "POST") return json({ ok: false, error: "post_only" }, 405);
  let b: Row = {};
  try { b = await req.json(); } catch (_e) { return json({ ok: false, error: "bad_json" }, 400); }
  const db = sb();
  const act = String(b.action ?? "");
  const who = await manager(db, b.code);
  if (!who) return json({ ok: false, error: "not_manager" });
  try {
    if (act === "who") return json({ ok: true, name: who });

    if (act === "sign") {
      const cat = String(b.cat ?? ""); if (!CATS.includes(cat)) return json({ ok: false, error: "bad_cat" });
      const stamp = new Date(Date.now() + 4 * 3600000).toISOString().replace(/\D/g, "").slice(0, 14);
      const path = `${cat}/${stamp}-${crypto.randomUUID().slice(0, 6)}-${slug(String(b.name ?? ""))}.pdf`;
      const r = await db.storage.from(BUCKET).createSignedUploadUrl(path);
      if (r.error || !r.data) return json({ ok: false, error: r.error?.message || "sign_failed" }, 500);
      return json({ ok: true, path: r.data.path || path, token: r.data.token });
    }

    if (act === "save") {
      const path = String(b.path ?? "");
      if (!/^(alc|bl|wine|drinks|set|other)\/[0-9]{14}-[a-z0-9-]+\.pdf$/.test(path)) return json({ ok: false, error: "bad_path" });
      const bytes = await stored(db, path);
      if (!bytes) return json({ ok: false, error: "file_missing" });
      const now = new Date().toISOString();
      if (b.id) {
        const cur = await db.from("foh_menus").select("id,path,bytes,uploaded_by,uploaded_at,history").eq("id", String(b.id)).eq("active", true).maybeSingle();
        if (!cur.data) return json({ ok: false, error: "not_found" });
        const hist = Array.isArray(cur.data.history) ? cur.data.history : [];
        hist.unshift({ path: cur.data.path, bytes: cur.data.bytes, by: cur.data.uploaded_by, at: cur.data.uploaded_at });
        const patch: Row = { path, bytes, uploaded_by: who, uploaded_at: now, history: hist.slice(0, 20) };
        const t = cleanTitle(b.title); if (t) patch.title = t;
        const u = await db.from("foh_menus").update(patch).eq("id", String(b.id));
        if (u.error) return json({ ok: false, error: u.error.message }, 500);
        return json({ ok: true, id: String(b.id) });
      }
      const cat = String(b.cat ?? ""); if (!CATS.includes(cat)) return json({ ok: false, error: "bad_cat" });
      const title = cleanTitle(b.title); if (!title) return json({ ok: false, error: "no_title" });
      const ins = await db.from("foh_menus").insert({ cat, title, path, bytes, uploaded_by: who, uploaded_at: now }).select("id").single();
      if (ins.error) return json({ ok: false, error: ins.error.message }, 500);
      return json({ ok: true, id: ins.data.id });
    }

    if (act === "rename") {
      const title = cleanTitle(b.title); if (!title) return json({ ok: false, error: "no_title" });
      const patch: Row = { title };
      if (b.cat != null) { const cat = String(b.cat); if (!CATS.includes(cat)) return json({ ok: false, error: "bad_cat" }); patch.cat = cat; }
      const u = await db.from("foh_menus").update(patch).eq("id", String(b.id ?? "")).eq("active", true).select("id");
      if (u.error) return json({ ok: false, error: u.error.message }, 500);
      return json({ ok: !!(u.data && u.data.length), error: u.data && u.data.length ? undefined : "not_found" });
    }

    if (act === "remove") {
      const u = await db.from("foh_menus").update({ active: false, removed_by: who, removed_at: new Date().toISOString() })
        .eq("id", String(b.id ?? "")).eq("active", true).select("id");
      if (u.error) return json({ ok: false, error: u.error.message }, 500);
      return json({ ok: !!(u.data && u.data.length), error: u.data && u.data.length ? undefined : "not_found" });
    }

    return json({ ok: false, error: "unknown_action" }, 400);
  } catch (e) {
    return json({ ok: false, error: String((e as Error)?.message || e) }, 500);
  }
});
