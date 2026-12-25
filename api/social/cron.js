// The publisher's timer endpoint. Call it every 1 to 5 minutes with the header
//   Authorization: Bearer <CRON_SECRET>
// Vercel Cron (Pro plan) sends that header by itself. On the free plan use an outside timer such as
// cron-job.org with the same header. See docs/SOCIAL_SETUP.md.
import { env } from "../_lib/social/env.js";
import { safeEqual } from "../_lib/social/crypto.js";
import { runScheduler } from "../_lib/social/publisher.js";

const reply = (data, status = 200) => new Response(JSON.stringify(data), { status, headers: { "Content-Type": "application/json", "Cache-Control": "no-store" } });

async function handle(request) {
  const auth = request.headers.get("authorization") || "";
  const given = auth.startsWith("Bearer ") ? auth.slice(7).trim() : "";
  if (env.cronSecret.length < 16 || !safeEqual(given, env.cronSecret)) return reply({ error: "Unauthorized" }, 401);
  try {
    return reply(await runScheduler());
  } catch (e) {
    console.error("social cron:", e);
    return reply({ error: String((e && e.message) || e).slice(0, 300) }, 500);
  }
}
export const GET = handle;
export const POST = handle;
