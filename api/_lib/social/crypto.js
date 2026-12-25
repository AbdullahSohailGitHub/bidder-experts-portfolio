// AES-256-GCM encryption for the LinkedIn and Meta tokens kept in the database.
// Key: SOCIAL_ENCRYPTION_KEY (64 hex characters, or any long random string, which is hashed to 32 bytes).
import nodeCrypto from "node:crypto";
import { env } from "./env.js";

function key() {
  const k = env.encryptionKey;
  if (k.length < 32) throw new Error("SOCIAL_ENCRYPTION_KEY is not set (needs a long random string, e.g. openssl rand -hex 32).");
  if (/^[0-9a-f]{64}$/i.test(k)) return Buffer.from(k, "hex");
  return nodeCrypto.createHash("sha256").update(k).digest();
}

export function encrypt(plain) {
  const iv = nodeCrypto.randomBytes(12);
  const c = nodeCrypto.createCipheriv("aes-256-gcm", key(), iv);
  const data = Buffer.concat([c.update(String(plain), "utf8"), c.final()]);
  return ["v1", iv.toString("base64url"), c.getAuthTag().toString("base64url"), data.toString("base64url")].join(".");
}

export function decrypt(blob) {
  const [ver, iv, tag, data] = String(blob || "").split(".");
  if (ver !== "v1" || !iv || !tag || !data) throw new Error("Stored token is unreadable. Reconnect the account.");
  const d = nodeCrypto.createDecipheriv("aes-256-gcm", key(), Buffer.from(iv, "base64url"));
  d.setAuthTag(Buffer.from(tag, "base64url"));
  return Buffer.concat([d.update(Buffer.from(data, "base64url")), d.final()]).toString("utf8");
}

export function safeEqual(a, b) {
  a = String(a || ""); b = String(b || "");
  const ha = nodeCrypto.createHash("sha256").update(a).digest();
  const hb = nodeCrypto.createHash("sha256").update(b).digest();
  return a.length > 0 && nodeCrypto.timingSafeEqual(ha, hb);
}

export function randomToken(bytes = 24) {
  return nodeCrypto.randomBytes(bytes).toString("base64url");
}
