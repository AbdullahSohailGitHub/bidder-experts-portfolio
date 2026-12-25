// The publisher: one pass picks approved rows whose time has come and publishes them.
// Called every few minutes by /api/social/cron (Vercel Cron or an outside timer such as cron-job.org).
import { all, one, run, getSetting, activity } from "./db.js";
import { env } from "./env.js";
import { decrypt, encrypt, randomToken } from "./crypto.js";
import { platformLabel } from "../../../js/social-rules.js";
import { publish } from "./platforms/index.js";
import { PlatformError } from "./platforms/http.js";
import { liRefresh } from "./platforms/linkedin.js";

export const RETRY_MINUTES = [5, 15, 45];          // 3 automatic retries, network errors and HTTP 5xx only
const STALE_LOCK_MS = 10 * 60 * 1000;               // functions stop after 5 minutes, so a lock this old is dead
const REFRESH_AHEAD_MS = 7 * 24 * 3600 * 1000;      // refresh tokens a week before they run out
const RUN_BUDGET_MS = 230 * 1000;                   // leave time before Vercel's 300 s limit

export async function publisherState() {
  const switchOn = (await getSetting("publishing_switch", "off")) === "on";
  return {
    envAllows: env.publishingEnabled,
    switchOn,
    mock: env.mock,
    active: env.publishingEnabled && switchOn,
    lastRun: Number(await getSetting("last_run", "0")) || null,
    lastRunSummary: safeJson(await getSetting("last_run_summary", "null"))
  };
}

function safeJson(s) { try { return JSON.parse(s); } catch (e) { return null; } }

export async function runScheduler(opts = {}) {
  const startedAt = Date.now();
  const summary = { checkedAt: startedAt, active: false, mock: env.mock, due: 0, published: 0, waiting: 0, retrying: 0, failed: 0, needsCheck: 0, skipped: 0, refreshed: 0 };

  await recoverStaleLocks();
  summary.refreshed = await refreshTokens();

  const state = await publisherState();
  summary.active = state.active;
  const now = Date.now();
  const due = await all(
    `SELECT id FROM social_targets WHERE status='approved' AND scheduled_at<=? AND (next_attempt_at IS NULL OR next_attempt_at<=?)
     ORDER BY scheduled_at LIMIT 25`, [now, now]);
  summary.due = due.length;

  if (state.active) {
    for (const t of due) {
      if (Date.now() - startedAt > RUN_BUDGET_MS) { summary.skipped++; continue; }
      const r = await publishOne(t.id);
      if (r === "published") summary.published++;
      else if (r === "waiting") summary.waiting++;
      else if (r === "retry") summary.retrying++;
      else if (r === "failed") summary.failed++;
      else if (r === "needs_check") summary.needsCheck++;
      else summary.skipped++;
    }
  } else {
    summary.skipped = due.length;
  }
  await run("INSERT INTO social_settings(key,value) VALUES('last_run',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [String(startedAt)]);
  await run("INSERT INTO social_settings(key,value) VALUES('last_run_summary',?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [JSON.stringify(summary)]);
  return summary;
}

// A row left in "publishing" means the server stopped mid-way. If the final publish call had already
// been sent, the post may be live, so it becomes "Needs check" and is never sent again automatically.
async function recoverStaleLocks() {
  const now = Date.now();
  const stale = await all("SELECT * FROM social_targets WHERE status='publishing' AND locked_at<?", [now - STALE_LOCK_MS]);
  for (const t of stale) {
    const stage = safeJson(t.stage) || {};
    const ids = { postId: t.post_id, targetId: t.id, platform: t.platform };
    if (stage.finalSent) {
      await run("UPDATE social_targets SET status='needs_check', locked_at=NULL, lock_token=NULL, last_error=?, updated_at=? WHERE id=? AND status='publishing'",
        ["Publishing stopped right after the post was sent. Check the page, then mark it Published or send it again.", now, t.id]);
      await activity("error", `${platformLabel(t.platform)}: publishing stopped after the post was sent. Marked Needs check.`, { ...ids, action: "needs_check" });
    } else {
      await run("UPDATE social_targets SET status='approved', locked_at=NULL, lock_token=NULL, next_attempt_at=?, updated_at=? WHERE id=? AND status='publishing'", [now, now, t.id]);
      await activity("warn", `${platformLabel(t.platform)}: publishing stopped before the post was sent. It will carry on in the next run.`, { ...ids, action: "recovered" });
    }
  }
}

async function refreshTokens() {
  if (env.mock) return 0;
  const soon = Date.now() + REFRESH_AHEAD_MS;
  const rows = await all("SELECT * FROM social_accounts WHERE is_test=0 AND refresh_enc IS NOT NULL AND token_expires_at IS NOT NULL AND token_expires_at<? AND platform IN ('linkedin_org','linkedin_person')", [soon]);
  let n = 0;
  for (const a of rows) {
    const trace = [];
    try {
      const kind = a.platform === "linkedin_org" ? "page" : "profile";
      const tok = await liRefresh(kind, decrypt(a.refresh_enc), trace);
      await run("UPDATE social_accounts SET token_enc=?, token_expires_at=?, refresh_enc=COALESCE(?, refresh_enc), refresh_expires_at=COALESCE(?, refresh_expires_at), needs_reconnect=0 WHERE id=?", [
        encrypt(tok.access_token), Date.now() + (tok.expires_in || 5184000) * 1000,
        tok.refresh_token ? encrypt(tok.refresh_token) : null,
        tok.refresh_token_expires_in ? Date.now() + tok.refresh_token_expires_in * 1000 : null, a.id]);
      await activity("info", `Refreshed the ${a.name} connection.`, { action: "refresh", platform: a.platform });
      n++;
    } catch (e) {
      await run("UPDATE social_accounts SET needs_reconnect=1 WHERE id=?", [a.id]);
      await activity("error", `Could not refresh the ${a.name} connection. Reconnect it on the Accounts tab. ${trace.join("; ")}`, { action: "refresh", platform: a.platform, httpStatus: e && e.status });
    }
  }
  return n;
}

export async function publishOne(targetId) {
  const now = Date.now();
  const lock = randomToken(12);
  const claimed = await run(
    `UPDATE social_targets SET status='publishing', locked_at=?, lock_token=?, updated_at=?
     WHERE id=? AND status='approved' AND scheduled_at<=? AND (next_attempt_at IS NULL OR next_attempt_at<=?)`,
    [now, lock, now, targetId, now, now]);
  if (!claimed) return "skipped"; // someone else has it, or it changed

  const t = await one("SELECT * FROM social_targets WHERE id=?", [targetId]);
  const label = platformLabel(t.platform);
  const ids = { postId: t.post_id, targetId: t.id, platform: t.platform };
  const attemptNo = (t.attempts || 0) + 1;
  const stage = safeJson(t.stage) || {};
  const trace = [];
  const notes = [];
  const release = (sql, args) => run(sql + " WHERE id=? AND lock_token=?", [...args, t.id, lock]);

  // Lock 1 and lock 2 are checked again here, in case the switch went off a moment ago.
  const st = await publisherState();
  if (!st.active) {
    await release("UPDATE social_targets SET status='approved', locked_at=NULL, lock_token=NULL, updated_at=?", [Date.now()]);
    return "skipped";
  }

  try {
    const post = await one("SELECT * FROM social_posts WHERE id=?", [t.post_id]);
    if (!post) throw new PlatformError("The post was deleted.", "fatal");
    const media = await all("SELECT * FROM social_media WHERE post_id=? ORDER BY role, sort", [t.post_id]);
    const account = t.account_id ? await one("SELECT * FROM social_accounts WHERE id=?", [t.account_id]) : null;
    if (!account) throw new PlatformError(`No ${label} account is connected for this row. Connect it on the Accounts tab.`, "fatal");
    if (account.needs_reconnect) throw new PlatformError(`The ${label} connection needs to be reconnected (Accounts tab).`, "fatal");
    if (account.token_expires_at && account.token_expires_at < Date.now() && !account.is_test) {
      await run("UPDATE social_accounts SET needs_reconnect=1 WHERE id=?", [account.id]);
      throw new PlatformError(`The ${label} connection expired. Reconnect it on the Accounts tab, then retry.`, "fatal");
    }
    const token = env.mock || account.is_test ? "test" : decrypt(account.token_enc || "");
    const caption = t.caption_override != null && t.caption_override !== "" ? t.caption_override : post.caption;

    const result = await publish({
      post, media, target: t, account, token, caption, stage, trace,
      saveStage: async (s) => { await run("UPDATE social_targets SET stage=? WHERE id=? AND lock_token=?", [JSON.stringify(s), t.id, lock]); },
      note: async (m) => { notes.push(m); }
    });

    if (result.done) {
      await release("UPDATE social_targets SET status='published', remote_id=?, remote_url=?, published_at=?, locked_at=NULL, lock_token=NULL, last_error=NULL, next_attempt_at=NULL, updated_at=?",
        [result.remoteId || "ok", result.remoteUrl || null, Date.now(), Date.now()]);
      await activity("info", `${label}: published${env.mock ? " (test mode, nothing was sent)" : ""}.${result.remoteUrl ? " " + result.remoteUrl : ""} ${summarize(trace, notes)}`.trim(), { ...ids, action: "published", attempt: attemptNo });
      return "published";
    }
    await release("UPDATE social_targets SET status='approved', locked_at=NULL, lock_token=NULL, next_attempt_at=?, last_error=NULL, updated_at=?", [Date.now() + result.waitMs, Date.now()]);
    await activity("info", `${label}: ${result.note} Checking again in the next run. ${summarize(trace, notes)}`.trim(), { ...ids, action: "waiting", attempt: attemptNo });
    return "waiting";
  } catch (e) {
    let kind = e instanceof PlatformError ? e.kind : e && e.retryable ? "retry" : "fatal";
    if (kind === "retry" && stage.finalSent) kind = "unclear";
    const msg = String((e && e.message) || e).slice(0, 1500);
    const httpStatus = e && e.status;
    if (e && e.reconnect && t.account_id) await run("UPDATE social_accounts SET needs_reconnect=1 WHERE id=?", [t.account_id]);

    if (kind === "unclear") {
      await release("UPDATE social_targets SET status='needs_check', last_error=?, locked_at=NULL, lock_token=NULL, updated_at=?", [msg, Date.now()]);
      await activity("error", `${label}: outcome unclear, marked Needs check. ${msg} ${summarize(trace, notes)}`, { ...ids, action: "needs_check", attempt: attemptNo, httpStatus });
      return "needs_check";
    }
    const retriesUsed = t.attempts || 0;
    if (kind === "retry" && retriesUsed < RETRY_MINUTES.length) {
      const wait = RETRY_MINUTES[retriesUsed];
      await release("UPDATE social_targets SET status='approved', attempts=?, next_attempt_at=?, last_error=?, locked_at=NULL, lock_token=NULL, updated_at=?",
        [retriesUsed + 1, Date.now() + wait * 60000, msg, Date.now()]);
      await activity("warn", `${label}: attempt ${attemptNo} failed, retrying in ${wait} min. ${msg} ${summarize(trace, notes)}`, { ...ids, action: "retry", attempt: attemptNo, httpStatus });
      return "retry";
    }
    await release("UPDATE social_targets SET status='failed', last_error=?, locked_at=NULL, lock_token=NULL, updated_at=?", [msg, Date.now()]);
    await activity("error", `${label}: failed${kind === "retry" ? " after 3 retries" : ""}. ${msg} ${summarize(trace, notes)}`, { ...ids, action: "failed", attempt: attemptNo, httpStatus });
    return "failed";
  }
}

function summarize(trace, notes) {
  const parts = [...notes, ...trace];
  return parts.length ? `[${parts.join(" · ")}]` : "";
}
