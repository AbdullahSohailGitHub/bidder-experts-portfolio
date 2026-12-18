#!/usr/bin/env node
// Makes the value for the ADMIN_PASSWORD_HASH environment variable in Vercel.
// Run:  node scripts/hash-password.mjs
// It asks for the password without showing it, then prints a hash to paste into Vercel.
// The password itself is never stored or sent anywhere.
import { webcrypto as crypto } from "node:crypto";
import readline from "node:readline";

const ITERATIONS = 310000;
const b64url = (buf) => Buffer.from(buf).toString("base64url");

const rl = readline.createInterface({ input: process.stdin, output: process.stdout, terminal: !!process.stdin.isTTY });
let muted = false;
// Hide what is typed: only the prompts are written to the screen.
rl._writeToOutput = (s) => { if (!muted) rl.output.write(s); };
const lines = rl[Symbol.asyncIterator]();
async function ask(prompt) {
  muted = false;
  rl.output.write(prompt);
  muted = true;
  const { value } = await lines.next();
  muted = false;
  rl.output.write("\n");
  return value || "";
}

const pw = await ask("New admin password: ");
const again = await ask("Type it again: ");
rl.close();
if (pw !== again) { console.error("The two passwords don't match."); process.exit(1); }
if (pw.length < 12) { console.error("Please use at least 12 characters."); process.exit(1); }

const salt = crypto.getRandomValues(new Uint8Array(16));
const key = await crypto.subtle.importKey("raw", new TextEncoder().encode(pw), "PBKDF2", false, ["deriveBits"]);
const bits = await crypto.subtle.deriveBits({ name: "PBKDF2", hash: "SHA-256", salt, iterations: ITERATIONS }, key, 256);
console.log("\nPaste this as the value of ADMIN_PASSWORD_HASH in Vercel:\n");
console.log(`pbkdf2$sha256$${ITERATIONS}$${b64url(salt)}$${b64url(bits)}`);
