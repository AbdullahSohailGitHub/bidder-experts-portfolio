// POST /api/admin/logout  ->  clears the session cookie.
import { json, clearedSessionCookie } from "../_lib/admin-auth.js";

export async function POST() {
  return json({ ok: true }, 200, { "Set-Cookie": clearedSessionCookie() });
}
