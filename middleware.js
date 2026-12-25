// Vercel Routing Middleware: the Invoice Maker, Proposal Writer and Social Scheduler pages are
// admin tools, so they are only served to someone with a valid admin session
// whose role allows that tool. Everything else on the site is untouched.
import { getSession } from "./api/_lib/admin-auth.js";

export const config = {
  matcher: ["/invoice", "/invoice.html", "/proposal", "/proposal.html", "/social", "/social.html"]
};

const PAGE_TAB = { invoice: "invoice", proposal: "proposal", social: "social" };

export default async function middleware(request) {
  const path = new URL(request.url).pathname.replace(/^\/+/, "").replace(/\.html$/, "");
  const tab = PAGE_TAB[path];
  if (!tab) return; // not a protected page: continue as normal

  let session = null;
  try { session = await getSession(request); } catch (e) { session = null; }
  if (session && session.tabs.indexOf(tab) !== -1) return; // allowed: serve the page

  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex, nofollow"><meta name="viewport" content="width=device-width,initial-scale=1"><title>Admin login required</title><style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#09100A;color:#E8F0E8;font-family:system-ui,-apple-system,Segoe UI,sans-serif;text-align:center;padding:24px}a{color:#B8FF3C}</style></head><body><div><h1 style="font-size:20px;margin:0 0 8px">Admin login required</h1><p style="opacity:.75;margin:0 0 16px">${session ? "Your account doesn't have access to this tool." : "Please log in to the admin panel first."}</p><a href="/">Back to bidderexperts.com</a></div></body></html>`;
  return new Response(html, {
    status: session ? 403 : 401,
    headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex" }
  });
}
