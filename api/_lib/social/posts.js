// Posts and their platform rows: create, edit, approve, retry. Every change is written to the Activity log.
import { all, one, run, newId, activity, getSetting } from "./db.js";
import { zonedToUtc } from "./time.js";
import { isAllowedMediaUrl, deleteStored } from "./storage.js";
import { checkTarget, PLATFORM_IDS, platformLabel, UPLOAD_TYPES, KINDS } from "../../../js/social-rules.js";

export class InputError extends Error {}
const KIND_IDS = KINDS.map((k) => k.id);

function safeTime(date, time, tz) {
  try { return zonedToUtc(String(date || ""), String(time || ""), tz); } catch (e) { throw new InputError("Pick a date and a time for every platform."); }
}

export async function timeZone() { return getSetting("timezone", "Asia/Karachi"); }

export async function getPost(id) {
  const post = await one("SELECT * FROM social_posts WHERE id=?", [id]);
  if (!post) return null;
  const media = await all("SELECT * FROM social_media WHERE post_id=? ORDER BY role, sort", [id]);
  const targets = await all("SELECT * FROM social_targets WHERE post_id=? ORDER BY scheduled_at, platform", [id]);
  return { post, media, targets };
}

export async function listPosts({ from, to } = {}) {
  let posts;
  if (from && to) {
    posts = await all(`SELECT DISTINCT p.* FROM social_posts p JOIN social_targets t ON t.post_id=p.id
      WHERE t.scheduled_at>=? AND t.scheduled_at<? ORDER BY p.created_at DESC`, [from, to]);
  } else {
    posts = await all("SELECT * FROM social_posts ORDER BY created_at DESC LIMIT 300");
  }
  if (!posts.length) return [];
  const ids = posts.map((p) => p.id);
  const q = ids.map(() => "?").join(",");
  const media = await all(`SELECT * FROM social_media WHERE post_id IN (${q}) ORDER BY role, sort`, ids);
  const targets = await all(`SELECT * FROM social_targets WHERE post_id IN (${q}) ORDER BY scheduled_at, platform`, ids);
  return posts.map((p) => ({ post: p, media: media.filter((m) => m.post_id === p.id), targets: targets.filter((t) => t.post_id === p.id) }));
}

function cleanMedia(list, kind) {
  if (!Array.isArray(list)) return [];
  const out = [];
  for (const m of list) {
    if (!m || typeof m !== "object") continue;
    const role = ["main", "thumbnail", "slide"].indexOf(m.role) !== -1 ? m.role : null;
    if (!role) throw new InputError("Unknown file role.");
    if (!isAllowedMediaUrl(m.url)) throw new InputError("A file address isn't from this site's storage. Upload the file again.");
    if (UPLOAD_TYPES.indexOf(m.mime) === -1) throw new InputError(`${m.filename || "A file"}: this file type isn't supported.`);
    out.push({ role, sort: Number(m.sort) || 0, url: String(m.url), filename: String(m.filename || "file").slice(0, 200), mime: m.mime, size: Math.max(0, Number(m.size) || 0) });
  }
  if (kind === "text") return [];
  if (out.filter((m) => m.role === "main").length > 1) throw new InputError("Only one main file per post.");
  if (out.filter((m) => m.role === "slide").length > 10) throw new InputError("10 slides at most.");
  return out;
}

const EDITABLE = (s) => s !== "published" && s !== "publishing";

// Creates or updates a post with its media and platform rows. Any change to an approved row
// (or to the post itself) puts that row back to Draft, so you always approve what will go out.
export async function savePost(input, actor) {
  const tz = await timeZone();
  const title = String(input.title || "").trim().slice(0, 200);
  const caption = String(input.caption || "");
  const kind = String(input.kind || "");
  const docTitle = String(input.doc_title || "").trim().slice(0, 200) || null;
  if (!title) throw new InputError("Add a title (only you see it).");
  if (KIND_IDS.indexOf(kind) === -1) throw new InputError("Pick a post type.");
  if (caption.length > 63206) throw new InputError("The caption is too long.");
  const media = cleanMedia(input.media, kind);
  const rows = (Array.isArray(input.targets) ? input.targets : []).map((t) => ({
    id: t.id ? String(t.id) : null,
    platform: String(t.platform || ""),
    caption_override: t.caption_override != null && String(t.caption_override).trim() !== "" ? String(t.caption_override) : null,
    account_id: t.account_id ? String(t.account_id) : null,
    scheduled_at: safeTime(t.date, t.time, tz)
  }));
  if (!rows.length) throw new InputError("Pick at least one platform.");
  const seen = new Set();
  for (const r of rows) {
    if (PLATFORM_IDS.indexOf(r.platform) === -1) throw new InputError("Unknown platform.");
    if (seen.has(r.platform)) throw new InputError(`${platformLabel(r.platform)} is listed twice.`);
    seen.add(r.platform);
  }
  const accounts = await all("SELECT id, platform FROM social_accounts ORDER BY connected_at");
  for (const r of rows) {
    if (r.account_id && !accounts.some((a) => a.id === r.account_id && a.platform === r.platform)) r.account_id = null;
    if (!r.account_id) { const a = accounts.find((x) => x.platform === r.platform); r.account_id = a ? a.id : null; }
  }

  const now = Date.now();
  let postId = input.id ? String(input.id) : null;
  let postChanged = true;
  if (postId) {
    const cur = await getPost(postId);
    if (!cur) throw new InputError("That post no longer exists.");
    if (cur.targets.some((t) => t.status === "publishing")) throw new InputError("This post is being published right now. Try again in a minute.");
    const sig = (m) => m.map((x) => [x.role, x.sort, x.url].join("|")).sort().join(",");
    postChanged = cur.post.title !== title || cur.post.caption !== caption || cur.post.kind !== kind || (cur.post.doc_title || null) !== docTitle || sig(cur.media) !== sig(media);
    await run("UPDATE social_posts SET title=?, caption=?, kind=?, doc_title=?, updated_at=? WHERE id=?", [title, caption, kind, docTitle, now, postId]);
    if (sig(cur.media) !== sig(media)) {
      const keep = new Set(media.map((m) => m.url));
      for (const old of cur.media) if (!keep.has(old.url)) await deleteStored(old.url);
      await run("DELETE FROM social_media WHERE post_id=?", [postId]);
      for (const m of media) await insertMedia(postId, m, now);
    }
    // platform rows
    for (const old of cur.targets) {
      const next = rows.find((r) => r.platform === old.platform);
      if (!next) {
        if (EDITABLE(old.status)) await run("DELETE FROM social_targets WHERE id=?", [old.id]);
        continue;
      }
      next.id = old.id;
      if (!EDITABLE(old.status)) continue; // published rows stay as they are
      const rowChanged = old.scheduled_at !== next.scheduled_at || (old.caption_override || null) !== next.caption_override || (old.account_id || null) !== next.account_id;
      if (rowChanged || postChanged) {
        const backToDraft = old.status !== "draft";
        await run(`UPDATE social_targets SET scheduled_at=?, caption_override=?, account_id=?, status='draft', attempts=0, next_attempt_at=NULL,
          stage=NULL, last_error=NULL, approved_at=NULL, approved_by=NULL, updated_at=? WHERE id=?`,
          [next.scheduled_at, next.caption_override, next.account_id, now, old.id]);
        if (backToDraft) await activity("info", `${platformLabel(old.platform)}: edited, so it's back to Draft until you approve it again.`, { action: "edit", postId, targetId: old.id, platform: old.platform, actor });
      }
    }
    for (const r of rows) if (!r.id) await insertTarget(postId, r, now);
    await activity("info", `Post "${title}" saved.`, { action: "edit", postId, actor });
  } else {
    postId = newId("p_");
    await run("INSERT INTO social_posts(id,title,caption,kind,doc_title,created_by,created_at,updated_at) VALUES(?,?,?,?,?,?,?,?)", [postId, title, caption, kind, docTitle, actor || null, now, now]);
    for (const m of media) await insertMedia(postId, m, now);
    for (const r of rows) await insertTarget(postId, r, now);
    await activity("info", `Post "${title}" created as a draft.`, { action: "create", postId, actor });
  }
  return postId;
}

async function insertMedia(postId, m, now) {
  await run("INSERT INTO social_media(id,post_id,role,sort,storage_key,url,filename,mime,size,created_at) VALUES(?,?,?,?,?,?,?,?,?,?)",
    [newId("m_"), postId, m.role, m.sort, m.url, m.url, m.filename, m.mime, m.size, now]);
}
async function insertTarget(postId, r, now) {
  await run("INSERT INTO social_targets(id,post_id,platform,account_id,caption_override,scheduled_at,status,updated_at) VALUES(?,?,?,?,?,?,'draft',?)",
    [newId("t_"), postId, r.platform, r.account_id, r.caption_override, r.scheduled_at, now]);
}

async function targetWithPost(id) {
  const t = await one("SELECT * FROM social_targets WHERE id=?", [id]);
  if (!t) throw new InputError("That row no longer exists.");
  return t;
}

export async function approveTarget(id, actor) {
  const t = await targetWithPost(id);
  if (t.status !== "draft") throw new InputError("Only Draft rows can be approved.");
  const cur = await getPost(t.post_id);
  const issues = checkTarget(cur.post, cur.media, t, { requireAccount: true });
  if (issues.length) throw new InputError(issues.join(" "));
  await run("UPDATE social_targets SET status='approved', attempts=0, next_attempt_at=NULL, stage=NULL, last_error=NULL, approved_at=?, approved_by=?, updated_at=? WHERE id=? AND status='draft'",
    [Date.now(), actor || null, Date.now(), id]);
  await activity("info", `${platformLabel(t.platform)}: approved.`, { action: "approve", postId: t.post_id, targetId: id, platform: t.platform, actor });
}

export async function toDraft(id, actor) {
  const t = await targetWithPost(id);
  if (["approved", "failed", "needs_check"].indexOf(t.status) === -1) throw new InputError("This row can't go back to Draft now.");
  await run("UPDATE social_targets SET status='draft', attempts=0, next_attempt_at=NULL, stage=NULL, approved_at=NULL, approved_by=NULL, updated_at=? WHERE id=? AND status=?",
    [Date.now(), id, t.status]);
  await activity("info", `${platformLabel(t.platform)}: moved back to Draft.`, { action: "draft", postId: t.post_id, targetId: id, platform: t.platform, actor });
}

// Failed: try again. Needs check: you confirmed it did NOT go out, send it again.
export async function retryTarget(id, actor) {
  const t = await targetWithPost(id);
  if (t.status !== "failed" && t.status !== "needs_check") throw new InputError("Only Failed or Needs check rows can be sent again.");
  await run("UPDATE social_targets SET status='approved', attempts=0, next_attempt_at=NULL, stage=NULL, last_error=NULL, updated_at=? WHERE id=? AND status=?", [Date.now(), id, t.status]);
  await activity("info", `${platformLabel(t.platform)}: ${t.status === "needs_check" ? "you checked it didn't go out, so it will be sent again" : "retry requested"}. It goes out in the next run.`, { action: "retry", postId: t.post_id, targetId: id, platform: t.platform, actor });
}

export async function markPublished(id, url, actor) {
  const t = await targetWithPost(id);
  if (t.status !== "needs_check") throw new InputError("Only Needs check rows can be marked as published.");
  url = String(url || "").trim();
  if (url && !/^https:\/\/(www\.)?(linkedin\.com|facebook\.com|instagram\.com)\//.test(url)) throw new InputError("Paste the post's LinkedIn, Facebook or Instagram link, or leave it empty.");
  await run("UPDATE social_targets SET status='published', remote_url=?, published_at=?, last_error=NULL, updated_at=? WHERE id=?", [url || null, Date.now(), Date.now(), id]);
  await activity("info", `${platformLabel(t.platform)}: you confirmed it went out. Marked Published.`, { action: "published", postId: t.post_id, targetId: id, platform: t.platform, actor });
}

export async function deleteTarget(id, actor) {
  const t = await targetWithPost(id);
  if (!EDITABLE(t.status)) throw new InputError("Published rows stay for the record.");
  await run("DELETE FROM social_targets WHERE id=?", [id]);
  await activity("info", `${platformLabel(t.platform)}: row removed.`, { action: "delete", postId: t.post_id, platform: t.platform, actor });
}

export async function deletePost(id, actor) {
  const cur = await getPost(id);
  if (!cur) return;
  if (cur.targets.some((t) => t.status === "publishing")) throw new InputError("This post is being published right now. Try again in a minute.");
  for (const m of cur.media) await deleteStored(m.url);
  await run("DELETE FROM social_media WHERE post_id=?", [id]);
  await run("DELETE FROM social_targets WHERE post_id=?", [id]);
  await run("DELETE FROM social_posts WHERE id=?", [id]);
  await activity("info", `Post "${cur.post.title}" deleted.`, { action: "delete", postId: id, actor });
}

// Week 1 seed: the browser uploads the seed folder's files first, then sends the manifest with their addresses.
export async function seedPosts(list, actor) {
  if (!Array.isArray(list) || !list.length) throw new InputError("No seed posts were sent.");
  let created = 0, skipped = 0;
  for (const p of list.slice(0, 50)) {
    if (await one("SELECT id FROM social_posts WHERE title=?", [String(p.title || "")])) { skipped++; continue; }
    const platforms = Array.from(new Set([...(Array.isArray(p.targets) ? p.targets : ["linkedin_org"]), ...(p.alsoPersonal ? ["linkedin_person"] : [])]));
    await savePost({
      title: p.title, caption: p.caption, kind: p.kind, doc_title: p.doc_title, media: p.media,
      targets: platforms.map((pl) => ({ platform: pl, date: p.date, time: p.time }))
    }, actor);
    created++;
  }
  await activity("info", `Week 1 seed: ${created} post${created === 1 ? "" : "s"} added as Drafts${skipped ? `, ${skipped} already there` : ""}.`, { action: "seed", actor });
  return { created, skipped };
}
