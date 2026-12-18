// Team accounts, managed on the server. Owner only.
//   GET    /api/admin/accounts                      -> [{ username, role }]
//   POST   /api/admin/accounts  { username, password, role }
//   DELETE /api/admin/accounts?username=NAME
// Password hashes never leave the server.
import {
  json, sameOrigin, getSession, setupStatus, readTeamAccounts, writeTeamAccounts,
  hashPassword, isOwnerName, VALID_ROLES
} from "../_lib/admin-auth.js";

async function requireOwner(request) {
  const s = await getSession(request);
  if (!s) return { error: json({ error: "Please log in again." }, 401) };
  if (!s.owner) return { error: json({ error: "Only the owner can manage team accounts." }, 403) };
  return { session: s };
}

export async function GET(request) {
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  try {
    const accounts = await readTeamAccounts();
    return json({ accounts: accounts.map((a) => ({ username: a.username, role: a.role })), setup: setupStatus() });
  } catch (e) {
    console.error(String(e));
    return json({ accounts: [], setup: setupStatus(), error: "Could not read team accounts from the database." }, 502);
  }
}

export async function POST(request) {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  if (!setupStatus().firebaseSecret) {
    return json({ error: "FIREBASE_DB_SECRET is not set in Vercel, so accounts can't be saved yet." }, 503);
  }
  let body;
  try { body = await request.json(); } catch (e) { body = null; }
  const username = String((body && body.username) || "").trim();
  const password = String((body && body.password) || "");
  const role = String((body && body.role) || "");
  if (!/^[A-Za-z0-9._-]{3,40}$/.test(username)) {
    return json({ error: "Username must be 3-40 letters, numbers, dots, dashes or underscores." }, 400);
  }
  if (isOwnerName(username)) return json({ error: "Username already taken." }, 400);
  if (password.length < 8 || password.length > 256) return json({ error: "Password must be at least 8 characters." }, 400);
  if (VALID_ROLES.indexOf(role) === -1) return json({ error: "Unknown role." }, 400);
  try {
    const accounts = await readTeamAccounts();
    if (accounts.some((a) => a.username.toLowerCase() === username.toLowerCase())) {
      return json({ error: "Username already taken." }, 400);
    }
    accounts.push({ username, role, hash: await hashPassword(password) });
    await writeTeamAccounts(accounts);
    return json({ ok: true, accounts: accounts.map((a) => ({ username: a.username, role: a.role })) });
  } catch (e) {
    console.error(String(e));
    return json({ error: "Could not save the account to the database." }, 502);
  }
}

export async function DELETE(request) {
  if (!sameOrigin(request)) return json({ error: "Forbidden" }, 403);
  const auth = await requireOwner(request);
  if (auth.error) return auth.error;
  if (!setupStatus().firebaseSecret) {
    return json({ error: "FIREBASE_DB_SECRET is not set in Vercel, so accounts can't be changed yet." }, 503);
  }
  const username = String(new URL(request.url).searchParams.get("username") || "").trim().toLowerCase();
  if (!username) return json({ error: "Missing username." }, 400);
  try {
    const accounts = await readTeamAccounts();
    const kept = accounts.filter((a) => a.username.toLowerCase() !== username);
    if (kept.length === accounts.length) return json({ error: "No such account." }, 404);
    await writeTeamAccounts(kept);
    return json({ ok: true, accounts: kept.map((a) => ({ username: a.username, role: a.role })) });
  } catch (e) {
    console.error(String(e));
    return json({ error: "Could not update the database." }, 502);
  }
}
