// Database access for the Social Scheduler: libSQL (Turso on Vercel, a local file in development).
import fs from "node:fs";
import path from "node:path";
import { fileURLToPath } from "node:url";
import { createClient } from "@libsql/client";
import { env } from "./env.js";

const HERE = path.dirname(fileURLToPath(import.meta.url));
const MIGRATIONS_DIR = path.resolve(HERE, "../../../db/migrations");

let client = null;
let ready = null;

export class SetupError extends Error {}

function getClient() {
  if (!client) {
    if (!env.databaseUrl) throw new SetupError("The scheduler's database isn't connected yet. Add DATABASE_URL (Turso) in Vercel. See docs/SOCIAL_SETUP.md.");
    client = createClient({ url: env.databaseUrl, authToken: env.databaseAuthToken });
  }
  return client;
}

// Splits a .sql file into statements (no semicolons inside strings in our migrations).
export function sqlStatements(text) {
  return text
    .split("\n").filter((l) => !/^\s*--/.test(l)).join("\n")
    .split(";").map((s) => s.trim()).filter(Boolean);
}

export function migrationFiles() {
  return fs.readdirSync(MIGRATIONS_DIR).filter((f) => /^\d+_.+\.sql$/.test(f)).sort();
}

export async function migrate() {
  const c = getClient();
  await c.execute("CREATE TABLE IF NOT EXISTS social_migrations (name TEXT PRIMARY KEY, applied_at INTEGER NOT NULL)");
  const done = new Set((await c.execute("SELECT name FROM social_migrations")).rows.map((r) => String(r.name)));
  const applied = [];
  for (const file of migrationFiles()) {
    if (done.has(file)) continue;
    const stmts = sqlStatements(fs.readFileSync(path.join(MIGRATIONS_DIR, file), "utf8"));
    for (const s of stmts) await c.execute(s);
    await c.execute({ sql: "INSERT INTO social_migrations(name, applied_at) VALUES(?, ?)", args: [file, Date.now()] });
    applied.push(file);
  }
  return applied;
}

export async function db() {
  if (!ready) ready = migrate().catch((e) => { ready = null; throw e; });
  await ready;
  return getClient();
}

export async function all(sql, args = []) {
  const r = await (await db()).execute({ sql, args });
  return r.rows.map((row) => {
    const o = {};
    for (const k of r.columns) o[k] = typeof row[k] === "bigint" ? Number(row[k]) : row[k];
    return o;
  });
}
export async function one(sql, args = []) {
  return (await all(sql, args))[0] || null;
}
export async function run(sql, args = []) {
  const r = await (await db()).execute({ sql, args });
  return r.rowsAffected;
}

export function newId(prefix = "") {
  const b = crypto.getRandomValues(new Uint8Array(12));
  return prefix + Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
}

export async function getSetting(key, fallback = null) {
  const r = await one("SELECT value FROM social_settings WHERE key=?", [key]);
  return r ? r.value : fallback;
}
export async function setSetting(key, value) {
  await run("INSERT INTO social_settings(key,value) VALUES(?,?) ON CONFLICT(key) DO UPDATE SET value=excluded.value", [key, String(value)]);
}

export async function activity(level, message, extra = {}) {
  await run(
    "INSERT INTO social_activity(at,level,action,post_id,target_id,platform,attempt,http_status,actor,message) VALUES(?,?,?,?,?,?,?,?,?,?)",
    [Date.now(), level, extra.action || null, extra.postId || null, extra.targetId || null, extra.platform || null,
      extra.attempt == null ? null : extra.attempt, extra.httpStatus == null ? null : extra.httpStatus, extra.actor || null,
      String(message).slice(0, 4000)]
  );
}
