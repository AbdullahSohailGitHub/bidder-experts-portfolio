// Connected accounts and the OAuth "state" values that protect the Connect buttons.
import { all, one, run, newId, activity } from "./db.js";
import { encrypt, randomToken } from "./crypto.js";

const STATE_TTL_MS = 15 * 60 * 1000;
export const OAUTH_COOKIE = "be_social_oauth";

export async function newState(provider, kind, user) {
  const s = randomToken(24);
  await run("DELETE FROM social_oauth_states WHERE created_at<?", [Date.now() - STATE_TTL_MS]);
  await run("INSERT INTO social_oauth_states(state,provider,kind,created_by,created_at) VALUES(?,?,?,?,?)", [s, provider, kind || "", user || "", Date.now()]);
  return s;
}

export async function takeState(state, provider) {
  if (!state) return null;
  const r = await one("SELECT * FROM social_oauth_states WHERE state=? AND provider=?", [state, provider]);
  await run("DELETE FROM social_oauth_states WHERE state=?", [state]);
  if (!r || r.created_at < Date.now() - STATE_TTL_MS) return null;
  return r;
}

export async function saveAccount(a, actor) {
  await run(
    `INSERT INTO social_accounts(id,platform,external_id,name,username,token_enc,refresh_enc,token_expires_at,refresh_expires_at,needs_reconnect,meta,connected_at,is_test)
     VALUES(?,?,?,?,?,?,?,?,?,0,?,?,?)
     ON CONFLICT(platform, external_id) DO UPDATE SET name=excluded.name, username=excluded.username, token_enc=excluded.token_enc,
       refresh_enc=excluded.refresh_enc, token_expires_at=excluded.token_expires_at, refresh_expires_at=excluded.refresh_expires_at,
       needs_reconnect=0, meta=excluded.meta, connected_at=excluded.connected_at, is_test=excluded.is_test`,
    [newId("a_"), a.platform, String(a.external_id), a.name, a.username || null,
      a.token ? encrypt(a.token) : null, a.refreshToken ? encrypt(a.refreshToken) : null,
      a.expiresAt || null, a.refreshExpiresAt || null, a.meta ? JSON.stringify(a.meta) : null, Date.now(), a.isTest ? 1 : 0]
  );
  const acc = await one("SELECT id FROM social_accounts WHERE platform=? AND external_id=?", [a.platform, String(a.external_id)]);
  if (acc) await run("UPDATE social_targets SET account_id=? WHERE platform=? AND account_id IS NULL AND status IN ('draft','failed')", [acc.id, a.platform]);
  await activity("info", `Connected ${a.name}.`, { action: "connect", platform: a.platform, actor });
  return acc && acc.id;
}

// Safe to send to the browser: never the tokens.
export async function listAccountsSafe() {
  const rows = await all("SELECT * FROM social_accounts ORDER BY platform, name");
  return rows.map((a) => ({
    id: a.id, platform: a.platform, name: a.name, username: a.username, external_id: a.external_id,
    token_expires_at: a.token_expires_at, refresh_expires_at: a.refresh_expires_at, has_refresh: !!a.refresh_enc,
    needs_reconnect: !!a.needs_reconnect, connected_at: a.connected_at, is_test: !!a.is_test
  }));
}

export function accountAlerts(accounts, now = Date.now()) {
  const out = [];
  const week = 7 * 24 * 3600 * 1000;
  for (const a of accounts) {
    if (a.is_test) continue;
    if (a.needs_reconnect) out.push({ level: "error", accountId: a.id, text: `${a.name} needs to be reconnected. Posts to it will fail until you do.` });
    else if (a.token_expires_at && a.token_expires_at < now) out.push({ level: "error", accountId: a.id, text: `The ${a.name} connection has expired. Reconnect it.` });
    else if (a.token_expires_at && a.token_expires_at < now + week && !a.has_refresh) out.push({ level: "warn", accountId: a.id, text: `The ${a.name} connection runs out soon. Reconnect it before then.` });
  }
  return out;
}

export async function addTestAccounts(actor) {
  const rows = [
    ["linkedin_org", "test-org", "Bidder Experts (test page)"],
    ["linkedin_person", "test-person", "Abdullah (test profile)"],
    ["facebook_page", "test-fb", "Bidder Experts Facebook (test)"],
    ["instagram", "test-ig", "@bidderexperts (test)"]
  ];
  for (const [platform, ext, name] of rows) {
    await saveAccount({ platform, external_id: ext, name, isTest: true }, actor);
  }
}
