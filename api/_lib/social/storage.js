// Media files. On Vercel they go to Vercel Blob with public addresses, because Instagram and Facebook
// download media from a public https URL. In local development (SOCIAL_LOCAL_STORAGE=1) they stay on disk.
import fs from "node:fs/promises";
import path from "node:path";
import { env } from "./env.js";

const LOCAL_ROOT = path.resolve(process.env.SOCIAL_LOCAL_DIR || "/tmp/be-social-media");
export const LOCAL_PREFIX = "/api/admin/social?op=local-media&key=";

export function isAllowedMediaUrl(url) {
  url = String(url || "");
  if (/^https:\/\/[a-z0-9]+\.public\.blob\.vercel-storage\.com\/social\/[A-Za-z0-9._\/-]+$/.test(url)) return true;
  if (env.localStorage && url.startsWith(LOCAL_PREFIX)) return true;
  return false;
}

export function safeName(name) {
  const base = String(name || "file").split(/[\\/]/).pop() || "file";
  return base.replace(/[^A-Za-z0-9._-]+/g, "-").replace(/^-+/, "").slice(0, 100) || "file";
}

function localKeyPath(key) {
  const full = path.resolve(LOCAL_ROOT, String(key));
  if (!full.startsWith(LOCAL_ROOT + path.sep)) throw new Error("Bad file path");
  return full;
}

export async function saveLocal(bytes, filename) {
  const key = `${crypto.randomUUID()}-${safeName(filename)}`;
  await fs.mkdir(LOCAL_ROOT, { recursive: true });
  await fs.writeFile(localKeyPath(key), bytes);
  return { key, url: LOCAL_PREFIX + encodeURIComponent(key) };
}
export async function readLocal(key) {
  return fs.readFile(localKeyPath(key));
}

// Absolute address for a stored file. Local files are only reachable on this computer (test mode).
export function absoluteUrl(url, origin) {
  if (/^https?:\/\//.test(url)) return url;
  return (origin || "http://localhost:3000") + url;
}

export async function readBytes(url, range) {
  if (url.startsWith(LOCAL_PREFIX)) {
    const buf = await readLocal(decodeURIComponent(url.slice(LOCAL_PREFIX.length)));
    return range ? buf.subarray(range[0], range[1] + 1) : buf;
  }
  const headers = range ? { Range: `bytes=${range[0]}-${range[1]}` } : {};
  const r = await fetch(url, { headers });
  if (!r.ok) {
    const e = new Error(`Could not read the stored file (HTTP ${r.status}).`);
    e.retryable = r.status >= 500;
    throw e;
  }
  return Buffer.from(await r.arrayBuffer());
}

export async function deleteStored(url) {
  try {
    if (url.startsWith(LOCAL_PREFIX)) { await fs.rm(localKeyPath(decodeURIComponent(url.slice(LOCAL_PREFIX.length))), { force: true }); return; }
    if (!env.blobToken || !isAllowedMediaUrl(url)) return;
    const { del } = await import("@vercel/blob");
    await del(url, { token: env.blobToken });
  } catch (e) { /* best effort */ }
}
