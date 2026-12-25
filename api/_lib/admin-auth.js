// Shared server-side helpers for the admin panel login.
//
// Everything secret lives in Vercel environment variables, never in the page:
//   ADMIN_PASSWORD_HASH   owner password hash made with `node scripts/hash-password.mjs`
//   ADMIN_PASSWORD        (alternative) the owner password itself, if you skip the hash
//   ADMIN_SESSION_SECRET  long random string used to sign the login cookie
//   FIREBASE_DB_SECRET    Firebase Realtime Database secret, used to read and save
//                         team accounts on the server (optional, but needed for team logins
//                         once the database is locked)
//   FIREBASE_DB_URL       (optional) override for the database address below
//
// Uses only Web Crypto, so the same file works in Vercel Functions and in middleware.js.

const DEFAULT_FIREBASE_DB_URL =
  "https://gen-lang-client-0443565912-default-rtdb.asia-southeast1.firebasedatabase.app";

export const SESSION_COOKIE = "be_admin_session";
export const SESSION_TTL_SECONDS = 12 * 60 * 60; // 12 hours

// Which admin tabs each role may open. Mirrors ROLE_PERMS in index.html.
export const ROLE_PERMS = {
  owner: ["invoice", "proposal", "nda", "leads", "crm", "stats", "settings", "social"],
  admin: ["invoice", "proposal", "nda", "leads", "crm", "stats", "settings", "social"],
  invoicer: ["invoice", "proposal", "nda"],
  proposal: ["proposal"],
  invoice: ["invoice"],
  contacts: ["leads", "crm"],
  viewer: ["invoice", "proposal"]
};
export const VALID_ROLES = Object.keys(ROLE_PERMS).filter((r) => r !== "owner");
const OWNER_NAMES = ["", "abdullah", "owner", "admin"];

const PBKDF2_ITERATIONS = 310000;
const enc = new TextEncoder();

function env(name) {
  const v = (typeof process !== "undefined" && process.env && process.env[name]) || "";
  return String(v).trim();
}

export function firebaseDbUrl() {
  return (env("FIREBASE_DB_URL") || DEFAULT_FIREBASE_DB_URL).replace(/\/+$/, "");
}

export function setupStatus() {
  return {
    ownerPassword: !!(env("ADMIN_PASSWORD_HASH") || env("ADMIN_PASSWORD")),
    sessionSecret: env("ADMIN_SESSION_SECRET").length >= 32,
    firebaseSecret: !!env("FIREBASE_DB_SECRET")
  };
}

// ---------- encoding helpers ----------
function b64urlFromBytes(bytes) {
  let s = "";
  const arr = new Uint8Array(bytes);
  for (let i = 0; i < arr.length; i++) s += String.fromCharCode(arr[i]);
  return btoa(s).replace(/\+/g, "-").replace(/\//g, "_").replace(/=+$/, "");
}
function bytesFromB64url(str) {
  const s = String(str).replace(/-/g, "+").replace(/_/g, "/");
  const bin = atob(s + "===".slice((s.length + 3) % 4));
  const out = new Uint8Array(bin.length);
  for (let i = 0; i < bin.length; i++) out[i] = bin.charCodeAt(i);
  return out;
}
function hex(bytes) {
  return Array.from(new Uint8Array(bytes)).map((b) => b.toString(16).padStart(2, "0")).join("");
}
// Constant-time comparison of two strings.
export function safeEqual(a, b) {
  a = String(a);
  b = String(b);
  let diff = a.length ^ b.length;
  const len = Math.max(a.length, b.length);
  for (let i = 0; i < len; i++) diff |= (a.charCodeAt(i) || 0) ^ (b.charCodeAt(i) || 0);
  return diff === 0;
}

export async function sha256Hex(text) {
  return hex(await crypto.subtle.digest("SHA-256", enc.encode(String(text))));
}

// ---------- password hashing ----------
async function pbkdf2(password, salt, iterations) {
  const key = await crypto.subtle.importKey("raw", enc.encode(String(password)), "PBKDF2", false, ["deriveBits"]);
  return crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations }, key, 256);
}

// Format: pbkdf2$sha256$<iterations>$<salt>$<hash>  (salt and hash in base64url)
export async function hashPassword(password) {
  const salt = crypto.getRandomValues(new Uint8Array(16));
  const bits = await pbkdf2(password, salt, PBKDF2_ITERATIONS);
  return `pbkdf2$sha256$${PBKDF2_ITERATIONS}$${b64urlFromBytes(salt)}$${b64urlFromBytes(bits)}`;
}

// Accepts the new PBKDF2 format and the old unsalted SHA-256 hex hashes that
// existing team accounts were saved with.
export async function verifyPassword(password, stored) {
  stored = String(stored || "");
  const parts = stored.split("$");
  if (parts.length === 5 && parts[0] === "pbkdf2" && parts[1] === "sha256") {
    const iterations = parseInt(parts[2], 10);
    if (!(iterations >= 10000 && iterations <= 5000000)) return false;
    const bits = await pbkdf2(password, bytesFromB64url(parts[3]), iterations);
    return safeEqual(b64urlFromBytes(bits), parts[4]);
  }
  if (/^[0-9a-f]{64}$/i.test(stored)) {
    return safeEqual(await sha256Hex(password), stored.toLowerCase());
  }
  return false;
}
export function isLegacyHash(stored) {
  return /^[0-9a-f]{64}$/i.test(String(stored || ""));
}

// A fixed hash used so a wrong username takes as long as a wrong password.
let dummyHash = null;
export async function burnTime(password) {
  if (!dummyHash) dummyHash = await hashPassword("not-a-real-password");
  await verifyPassword(password, dummyHash);
}

export async function verifyOwnerPassword(password) {
  const hash = env("ADMIN_PASSWORD_HASH");
  if (hash) return verifyPassword(password, hash);
  const plain = env("ADMIN_PASSWORD");
  if (plain) {
    // Compare digests so the comparison time doesn't depend on the password length.
    return safeEqual(await sha256Hex(password), await sha256Hex(plain));
  }
  return false;
}

export function isOwnerName(username) {
  return OWNER_NAMES.indexOf(String(username || "").trim().toLowerCase()) !== -1;
}

// ---------- signed session cookie ----------
async function hmacKey() {
  const secret = env("ADMIN_SESSION_SECRET");
  if (secret.length < 32) throw new Error("ADMIN_SESSION_SECRET is missing or shorter than 32 characters");
  return crypto.subtle.importKey("raw", enc.encode(secret), { name: "HMAC", hash: "SHA-256" }, false, ["sign"]);
}
async function sign(data) {
  return b64urlFromBytes(await crypto.subtle.sign("HMAC", await hmacKey(), enc.encode(data)));
}

export async function createSessionToken(user) {
  const payload = {
    u: user.username,
    r: user.owner ? "owner" : user.role,
    o: !!user.owner,
    exp: Math.floor(Date.now() / 1000) + SESSION_TTL_SECONDS
  };
  const body = b64urlFromBytes(enc.encode(JSON.stringify(payload)));
  return `${body}.${await sign(body)}`;
}

export async function readSessionToken(token) {
  try {
    if (!token || typeof token !== "string") return null;
    const [body, sig] = token.split(".");
    if (!body || !sig) return null;
    if (!safeEqual(await sign(body), sig)) return null;
    const p = JSON.parse(new TextDecoder().decode(bytesFromB64url(body)));
    if (!p || typeof p.exp !== "number" || p.exp < Math.floor(Date.now() / 1000)) return null;
    const role = p.o ? "owner" : String(p.r || "");
    if (!ROLE_PERMS[role]) return null;
    return { username: String(p.u || ""), role, owner: !!p.o, tabs: ROLE_PERMS[role].slice(), exp: p.exp };
  } catch (e) {
    return null;
  }
}

export function getCookie(request, name) {
  const header = request.headers.get("cookie") || "";
  for (const part of header.split(";")) {
    const i = part.indexOf("=");
    if (i === -1) continue;
    if (part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}

export async function getSession(request) {
  return readSessionToken(getCookie(request, SESSION_COOKIE));
}

export function sessionCookie(token) {
  return `${SESSION_COOKIE}=${encodeURIComponent(token)}; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=${SESSION_TTL_SECONDS}`;
}
export function clearedSessionCookie() {
  return `${SESSION_COOKIE}=; Path=/; HttpOnly; Secure; SameSite=Strict; Max-Age=0`;
}

// ---------- request helpers ----------
export function json(data, status = 200, extraHeaders = {}) {
  return new Response(JSON.stringify(data), {
    status,
    headers: { "Content-Type": "application/json", "Cache-Control": "no-store", ...extraHeaders }
  });
}

// Requests that change something must come from this same site.
export function sameOrigin(request) {
  const origin = request.headers.get("origin");
  if (!origin) return false;
  try {
    return new URL(origin).host === new URL(request.url).host;
  } catch (e) {
    return false;
  }
}

export function clientIp(request) {
  const fwd = request.headers.get("x-forwarded-for") || "";
  return (fwd.split(",")[0] || request.headers.get("x-real-ip") || "unknown").trim();
}

// ---------- Firebase (server-side only) ----------
function firebaseUrl(path) {
  const secret = env("FIREBASE_DB_SECRET");
  return `${firebaseDbUrl()}/${path}.json${secret ? `?auth=${encodeURIComponent(secret)}` : ""}`;
}

function normaliseAccounts(data) {
  const list = Array.isArray(data)
    ? data
    : data && typeof data === "object"
      ? Object.keys(data).map((k) => data[k])
      : [];
  return list.filter((a) => a && typeof a.username === "string" && a.username.trim());
}

export async function readTeamAccounts() {
  const r = await fetch(firebaseUrl("be_accounts"), { cache: "no-store" });
  if (!r.ok) throw new Error(`Firebase read failed (HTTP ${r.status})`);
  return normaliseAccounts(await r.json());
}

export async function writeTeamAccounts(accounts) {
  if (!env("FIREBASE_DB_SECRET")) throw new Error("FIREBASE_DB_SECRET is not set");
  const clean = accounts.map((a) => ({ username: a.username, role: a.role, hash: a.hash }));
  const r = await fetch(firebaseUrl("be_accounts"), {
    method: "PUT",
    headers: { "Content-Type": "application/json" },
    body: JSON.stringify(clean)
  });
  if (!r.ok) throw new Error(`Firebase write failed (HTTP ${r.status})`);
}

// ---------- login rate limiting ----------
// 5 failed attempts per 15 minutes for each IP address. Counted in memory, and
// also in Firebase (under a locked path) when FIREBASE_DB_SECRET is set, so the
// limit holds across server instances.
const MAX_FAILURES = 5;
const WINDOW_MS = 15 * 60 * 1000;
const memoryAttempts = new Map();

async function attemptKey(ip) {
  return (await sha256Hex(`be-login:${ip}`)).slice(0, 32);
}

async function readRemoteAttempts(key) {
  if (!env("FIREBASE_DB_SECRET")) return null;
  try {
    const r = await fetch(firebaseUrl(`be_login_attempts/${key}`), { cache: "no-store" });
    if (!r.ok) return null;
    return await r.json();
  } catch (e) {
    return null;
  }
}
async function writeRemoteAttempts(key, value) {
  if (!env("FIREBASE_DB_SECRET")) return;
  try {
    await fetch(firebaseUrl(`be_login_attempts/${key}`), {
      method: value ? "PUT" : "DELETE",
      headers: { "Content-Type": "application/json" },
      body: value ? JSON.stringify(value) : undefined
    });
  } catch (e) {
    /* best effort */
  }
}

function freshest(a, b, now) {
  const ok = (x) => x && typeof x.first === "number" && now - x.first < WINDOW_MS;
  const A = ok(a) ? a : null;
  const B = ok(b) ? b : null;
  if (A && B) return (A.count || 0) >= (B.count || 0) ? A : B;
  return A || B || null;
}

// Returns { blocked, retryAfter } and a key to pass to recordFailure / clearFailures.
export async function checkRateLimit(ip) {
  const key = await attemptKey(ip);
  const now = Date.now();
  const entry = freshest(memoryAttempts.get(key), await readRemoteAttempts(key), now);
  if (entry && entry.count >= MAX_FAILURES) {
    return { key, blocked: true, retryAfter: Math.ceil((entry.first + WINDOW_MS - now) / 1000) };
  }
  return { key, blocked: false, entry };
}

export async function recordFailure(limit) {
  const now = Date.now();
  const prev = limit.entry && now - limit.entry.first < WINDOW_MS ? limit.entry : { count: 0, first: now };
  const next = { count: (prev.count || 0) + 1, first: prev.first };
  memoryAttempts.set(limit.key, next);
  if (memoryAttempts.size > 5000) memoryAttempts.clear();
  await writeRemoteAttempts(limit.key, next);
}

export async function clearFailures(limit) {
  memoryAttempts.delete(limit.key);
  if (limit.entry) await writeRemoteAttempts(limit.key, null);
}
