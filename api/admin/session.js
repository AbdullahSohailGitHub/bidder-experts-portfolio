// GET /api/admin/session  ->  who is logged in (from the signed cookie), or 401.
import { json, getSession, setupStatus } from "../_lib/admin-auth.js";

export async function GET(request) {
  const status = setupStatus();
  if (!status.sessionSecret) return json({ loggedIn: false, setup: status }, 401);
  const s = await getSession(request);
  if (!s) return json({ loggedIn: false }, 401);
  return json({
    loggedIn: true,
    user: { username: s.username, owner: s.owner, role: s.role, tabs: s.tabs },
    // Only the owner needs to see which server settings are in place.
    setup: s.owner ? status : undefined
  });
}
