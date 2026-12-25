// Social Scheduler API for the admin panel (Owner and Full access logins only).
// One function serves every screen, so the site stays inside Vercel Hobby's limit on functions.
//   GET  /api/admin/social?op=state | posts | post&id= | activity
//   POST /api/admin/social?op=save-post | approve | to-draft | retry | mark-published | delete-target |
//        delete-post | settings | run-now | disconnect | test-accounts | seed | upload
import { json, sameOrigin, getSession } from "../_lib/admin-auth.js";
import { all, one, run, setSetting, getSetting, activity, SetupError } from "../_lib/social/db.js";
import { env, setupChecks } from "../_lib/social/env.js";
import { validTimeZone } from "../_lib/social/time.js";
import { saveLocal, readLocal, LOCAL_PREFIX } from "../_lib/social/storage.js";
import { listAccountsSafe, accountAlerts, addTestAccounts } from "../_lib/social/accounts.js";
import { publisherState, runScheduler } from "../_lib/social/publisher.js";
import {
  InputError, getPost, listPosts, savePost, approveTarget, toDraft, retryTarget, markPublished,
  deleteTarget, deletePost, seedPosts, timeZone
} from "../_lib/social/posts.js";
import { UPLOAD_TYPES, UPLOAD_MAX_BYTES } from "../../js/social-rules.js";

async function requireSocial(request) {
  const s = await getSession(request);
  if (!s) return { error: json({ error: "Please log in again." }, 401) };
  if (s.tabs.indexOf("social") === -1) return { error: json({ error: "Your login doesn't have access to the Social Scheduler." }, 403) };
  return { session: s };
}

function fail(e) {
  if (e instanceof InputError) return json({ error: e.message }, 400);
  if (e instanceof SetupError) return json({ error: e.message, setup: true }, 503);
  console.error("social api:", e);
  return json({ error: "Something went wrong on the server. " + String((e && e.message) || "").slice(0, 200) }, 500);
}

async function stateSnapshot() {
  const accounts = await listAccountsSafe();
  const counts = await all("SELECT status, COUNT(*) n FROM social_targets GROUP BY status");
  return {
    setup: setupChecks(),
    publisher: await publisherState(),
    settings: { timezone: await timeZone(), default_time: await getSetting("default_time", "18:00") },
    accounts,
    alerts: accountAlerts(accounts),
    counts: Object.fromEntries(counts.map((c) => [c.status, c.n]))
  };
}

export async function GET(request) {
  const auth = await requireSocial(request);
  if (auth.error) return auth.error;
  const url = new URL(request.url);
  const op = url.searchParams.get("op") || "state";
  try {
    if (op === "local-media") {
      if (!env.localStorage) return json({ error: "Not found" }, 404);
      const key = url.searchParams.get("key") || "";
      const buf = await readLocal(key);
      const ext = key.split(".").pop().toLowerCase();
      const type = { mp4: "video/mp4", jpg: "image/jpeg", jpeg: "image/jpeg", png: "image/png", pdf: "application/pdf" }[ext] || "application/octet-stream";
      return new Response(buf, { headers: { "Content-Type": type, "Cache-Control": "private, max-age=3600" } });
    }
    if (op === "state") return json(await stateSnapshot());
    if (op === "posts") {
      const from = Number(url.searchParams.get("from")) || 0;
      const to = Number(url.searchParams.get("to")) || 0;
      return json({ posts: await listPosts(from && to ? { from, to } : {}) });
    }
    if (op === "post") {
      const p = await getPost(String(url.searchParams.get("id") || ""));
      return p ? json(p) : json({ error: "Post not found." }, 404);
    }
    if (op === "activity") {
      const limit = Math.min(500, Number(url.searchParams.get("limit")) || 200);
      const target = url.searchParams.get("target");
      const rows = target
        ? await all("SELECT * FROM social_activity WHERE target_id=? ORDER BY id DESC LIMIT ?", [target, limit])
        : await all("SELECT * FROM social_activity ORDER BY id DESC LIMIT ?", [limit]);
      return json({ activity: rows });
    }
    return json({ error: "Unknown request." }, 400);
  } catch (e) { return fail(e); }
}

export async function POST(request) {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  const auth = await requireSocial(request);
  if (auth.error) return auth.error;
  const actor = auth.session.username || (auth.session.owner ? "owner" : "admin");
  const op = new URL(request.url).searchParams.get("op") || "";

  try {
    // Direct browser upload to Vercel Blob: this only hands out a short-lived upload token.
    if (op === "upload") {
      if (!env.blobToken) return json({ error: "Vercel Blob isn't connected yet, so files can't be uploaded. See docs/SOCIAL_SETUP.md." }, 503);
      const { handleUpload } = await import("@vercel/blob/client");
      const body = await request.json();
      const r = await handleUpload({
        body, request, token: env.blobToken,
        onBeforeGenerateToken: async (pathname) => {
          if (!/^social\/[A-Za-z0-9._-]{1,120}$/.test(pathname)) throw new Error("Bad file name.");
          return { allowedContentTypes: UPLOAD_TYPES, maximumSizeInBytes: UPLOAD_MAX_BYTES, addRandomSuffix: true };
        }
      });
      return json(r);
    }
    // Local development only (SOCIAL_LOCAL_STORAGE=1, never on Vercel).
    if (op === "upload-local") {
      if (!env.localStorage) return json({ error: "Not available." }, 404);
      const name = decodeURIComponent(request.headers.get("x-filename") || "file");
      const bytes = Buffer.from(await request.arrayBuffer());
      const r = await saveLocal(bytes, name);
      return json({ url: r.url });
    }

    let body = {};
    try { body = await request.json(); } catch (e) { body = {}; }

    if (op === "save-post") { const id = await savePost(body, actor); return json({ ok: true, id, post: await getPost(id) }); }
    if (op === "approve") { await approveTarget(String(body.id || ""), actor); return json({ ok: true }); }
    if (op === "to-draft") { await toDraft(String(body.id || ""), actor); return json({ ok: true }); }
    if (op === "retry") { await retryTarget(String(body.id || ""), actor); return json({ ok: true }); }
    if (op === "mark-published") { await markPublished(String(body.id || ""), body.url, actor); return json({ ok: true }); }
    if (op === "delete-target") { await deleteTarget(String(body.id || ""), actor); return json({ ok: true }); }
    if (op === "delete-post") { await deletePost(String(body.id || ""), actor); return json({ ok: true }); }

    if (op === "settings") {
      if (body.timezone !== undefined) {
        const tz = String(body.timezone || "").trim();
        if (!validTimeZone(tz)) throw new InputError("That time zone isn't recognised. Example: Asia/Karachi");
        await setSetting("timezone", tz);
      }
      if (body.default_time !== undefined) {
        if (!/^\d{2}:\d{2}$/.test(String(body.default_time))) throw new InputError("Default time looks like 18:00.");
        await setSetting("default_time", String(body.default_time));
      }
      if (body.publishing_switch !== undefined) {
        const on = body.publishing_switch === true || body.publishing_switch === "on";
        if (on && !env.publishingEnabled) throw new InputError("PUBLISHING_ENABLED isn't \"true\" in Vercel, so the switch can't be turned on. Both locks must be on.");
        await setSetting("publishing_switch", on ? "on" : "off");
        await activity(on ? "warn" : "info", on ? `Publishing switched ON${env.mock ? " (test mode: nothing is really sent)" : ""}. Approved rows go out at their times.` : "Publishing switched off.", { action: "settings", actor });
      }
      return json(await stateSnapshot());
    }
    if (op === "run-now") { const summary = await runScheduler(); return json({ ok: true, summary, state: await stateSnapshot() }); }
    if (op === "disconnect") {
      const id = String(body.id || "");
      const a = await one("SELECT name, platform FROM social_accounts WHERE id=?", [id]);
      if (!a) throw new InputError("That account isn't connected.");
      await run("UPDATE social_targets SET account_id=NULL, status=CASE WHEN status='approved' THEN 'draft' ELSE status END, stage=CASE WHEN status='approved' THEN NULL ELSE stage END WHERE account_id=? AND status IN ('draft','approved','failed')", [id]);
      await run("DELETE FROM social_accounts WHERE id=?", [id]);
      await activity("info", `Disconnected ${a.name}. Its approved rows went back to Draft.`, { action: "disconnect", platform: a.platform, actor });
      return json(await stateSnapshot());
    }
    if (op === "test-accounts") {
      if (!env.mock) throw new InputError("Test accounts are only for test mode (MOCK_PLATFORMS=true).");
      await addTestAccounts(actor);
      return json(await stateSnapshot());
    }
    if (op === "seed") { const r = await seedPosts(body.posts, actor); return json({ ok: true, ...r }); }
    return json({ error: "Unknown request." }, 400);
  } catch (e) { return fail(e); }
}
