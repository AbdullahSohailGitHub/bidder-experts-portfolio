// POST /api/admin/login  { username, password }
// Checks the password on the server and sets a signed, HttpOnly session cookie.
import {
  json, sameOrigin, clientIp, setupStatus, isOwnerName, verifyOwnerPassword,
  readTeamAccounts, writeTeamAccounts, verifyPassword, isLegacyHash, hashPassword,
  burnTime, createSessionToken, sessionCookie, checkRateLimit, recordFailure,
  clearFailures, ROLE_PERMS
} from "../_lib/admin-auth.js";

const FAIL_DELAY_MS = 400;
const sleep = (ms) => new Promise((r) => setTimeout(r, ms));

export async function POST(request) {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);

  const status = setupStatus();
  if (!status.ownerPassword || !status.sessionSecret) {
    return json({ error: "Admin login is not set up on the server yet." }, 503);
  }

  let body;
  try { body = await request.json(); } catch (e) { body = null; }
  const username = String((body && body.username) || "").trim().slice(0, 64);
  const password = String((body && body.password) || "");
  if (!password || password.length > 256) return json({ error: "Please enter your password." }, 400);

  const limit = await checkRateLimit(clientIp(request));
  if (limit.blocked) {
    return json(
      { error: "Too many failed attempts. Please wait and try again." },
      429,
      { "Retry-After": String(limit.retryAfter) }
    );
  }

  let user = null;

  // Owner: username left empty, or abdullah / owner / admin.
  if (isOwnerName(username)) {
    if (await verifyOwnerPassword(password)) user = { username: "Abdullah", owner: true, role: "owner" };
  }

  // Team account: username and password must both match.
  if (!user && username && !isOwnerName(username)) {
    let accounts = [];
    try { accounts = await readTeamAccounts(); } catch (e) { console.error(String(e)); }
    const acct = accounts.find((a) => a.username.toLowerCase() === username.toLowerCase());
    if (acct && ROLE_PERMS[acct.role] && acct.role !== "owner" && (await verifyPassword(password, acct.hash))) {
      user = { username: acct.username, owner: false, role: acct.role };
      // Upgrade old unsalted SHA-256 hashes to PBKDF2 on the next good login.
      if (isLegacyHash(acct.hash) && status.firebaseSecret) {
        try {
          const upgraded = await hashPassword(password);
          await writeTeamAccounts(accounts.map((a) => (a === acct ? { ...a, hash: upgraded } : a)));
        } catch (e) { console.error(String(e)); }
      }
    } else if (!acct) {
      await burnTime(password);
    }
  }

  if (!user) {
    await recordFailure(limit);
    await sleep(FAIL_DELAY_MS);
    return json({ error: username ? "Incorrect username or password." : "Incorrect password. Please try again." }, 401);
  }

  await clearFailures(limit);
  const token = await createSessionToken(user);
  return json(
    { ok: true, user: { username: user.username, owner: user.owner, role: user.role, tabs: ROLE_PERMS[user.role].slice() } },
    200,
    { "Set-Cookie": sessionCookie(token) }
  );
}
