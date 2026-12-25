// "Connect LinkedIn" and "Connect Facebook/Instagram".
//   Start:    /api/social/oauth?provider=linkedin&kind=profile|page   or   ?provider=meta
//   Return:   /api/social/oauth/linkedin/callback  and  /api/social/oauth/meta/callback
//             (vercel.json rewrites those two to this function). Add them as redirect URLs in the apps.
// The admin login cookie is SameSite=Strict, so it isn't sent when LinkedIn or Facebook sends you back.
// The return step is checked with a one-time state value that an admin session created, plus a
// short-lived cookie that ties it to the same browser.
import { getSession } from "../_lib/admin-auth.js";
import { env } from "../_lib/social/env.js";
import { activity } from "../_lib/social/db.js";
import { newState, takeState, saveAccount, OAUTH_COOKIE } from "../_lib/social/accounts.js";
import { liAuthorizeUrl, liCreds, liExchange, liMe, liAdminOrgs } from "../_lib/social/platforms/linkedin.js";
import { metaAuthorizeUrl, metaExchange, metaPages } from "../_lib/social/platforms/meta.js";

function origin(request) { return env.appUrl || new URL(request.url).origin; }
const redirectUri = (request, provider) => `${origin(request)}/api/social/oauth/${provider}/callback`;

function cookieValue(request, name) {
  for (const part of (request.headers.get("cookie") || "").split(";")) {
    const i = part.indexOf("=");
    if (i !== -1 && part.slice(0, i).trim() === name) return decodeURIComponent(part.slice(i + 1).trim());
  }
  return "";
}
const esc = (s) => String(s).replace(/[&<>"']/g, (c) => ({ "&": "&amp;", "<": "&lt;", ">": "&gt;", '"': "&quot;", "'": "&#39;" }[c]));

// A small page (not a redirect) so the next page load counts as same-site and the admin cookie is sent.
function donePage(ok, message) {
  const html = `<!DOCTYPE html><html lang="en"><head><meta charset="utf-8"><meta name="robots" content="noindex"><meta name="viewport" content="width=device-width,initial-scale=1"><title>${ok ? "Connected" : "Not connected"}</title>
<style>body{margin:0;min-height:100vh;display:flex;align-items:center;justify-content:center;background:#0A0E0A;color:#E8F0E8;font-family:system-ui,-apple-system,Segoe UI,sans-serif;text-align:center;padding:24px}a{color:#B8FF3C}.b{max-width:460px}</style></head>
<body><div class="b"><h1 style="font-size:20px;margin:0 0 10px">${ok ? "Connected" : "Not connected"}</h1><p style="opacity:.8;line-height:1.5">${esc(message)}</p><p><a href="/admin#social">Back to the Social Scheduler</a></p></div>
<script>try{localStorage.setItem('be_social_flash',JSON.stringify({ok:${ok ? "true" : "false"},text:${JSON.stringify(String(message)).replace(/</g, "\\u003c")},at:Date.now()}));}catch(e){}
try{if(window.opener&&window.opener.location.origin===location.origin){window.opener.postMessage({beSocialOauth:true},location.origin);setTimeout(function(){window.close();},600);}else{setTimeout(function(){location.replace('/admin#social');},1200);}}catch(e){setTimeout(function(){location.replace('/admin#social');},1200);}</script></body></html>`;
  return new Response(html, { status: 200, headers: { "Content-Type": "text/html; charset=utf-8", "Cache-Control": "no-store", "X-Robots-Tag": "noindex", "Set-Cookie": `${OAUTH_COOKIE}=; Path=/api/social; HttpOnly; Secure; SameSite=Lax; Max-Age=0` } });
}

function text(msg, status) { return new Response(msg, { status, headers: { "Content-Type": "text/plain; charset=utf-8", "Cache-Control": "no-store" } }); }

export async function GET(request) {
  const url = new URL(request.url);
  const provider = url.searchParams.get("provider") || (url.pathname.includes("/linkedin/") ? "linkedin" : url.pathname.includes("/meta/") ? "meta" : "");
  const isCallback = url.searchParams.get("step") === "callback" || /\/callback$/.test(url.pathname) || url.searchParams.has("code") || url.searchParams.has("error");
  if (provider !== "linkedin" && provider !== "meta") return text("Unknown provider.", 400);

  if (!isCallback) {
    const s = await getSession(request);
    if (!s || s.tabs.indexOf("social") === -1) return text("Please log in to the admin panel first.", 401);
    let target;
    if (provider === "linkedin") {
      const kind = url.searchParams.get("kind") === "page" ? "page" : "profile";
      if (!liCreds(kind).id) return donePage(false, kind === "page" ? "The LinkedIn company page app isn't set up yet (LINKEDIN_PAGE_CLIENT_ID). It needs LinkedIn's Community Management approval first." : "The LinkedIn app keys aren't set in Vercel yet (LINKEDIN_CLIENT_ID and LINKEDIN_CLIENT_SECRET).");
      target = liAuthorizeUrl(kind, await newState("linkedin", kind, s.username), redirectUri(request, "linkedin"));
    } else {
      if (!env.meta.appId || !env.meta.appSecret) return donePage(false, "The Meta app keys aren't set in Vercel yet (META_APP_ID and META_APP_SECRET).");
      target = metaAuthorizeUrl(await newState("meta", "", s.username), redirectUri(request, "meta"));
    }
    const state = new URL(target).searchParams.get("state");
    return new Response(null, { status: 302, headers: { Location: target, "Cache-Control": "no-store", "Set-Cookie": `${OAUTH_COOKIE}=${encodeURIComponent(state)}; Path=/api/social; HttpOnly; Secure; SameSite=Lax; Max-Age=900` } });
  }

  // Return from LinkedIn / Facebook
  const name = provider === "linkedin" ? "LinkedIn" : "Facebook";
  if (url.searchParams.get("error")) return donePage(false, `${name} said: ${url.searchParams.get("error_description") || url.searchParams.get("error")}`);
  const stateParam = url.searchParams.get("state") || "";
  if (!stateParam || cookieValue(request, OAUTH_COOKIE) !== stateParam) return donePage(false, "This sign-in didn't start from your admin panel in this browser, or it took too long. Please press Connect again.");
  const st = await takeState(stateParam, provider);
  if (!st) return donePage(false, "That sign-in link expired. Please press Connect again.");
  const actor = st.created_by || "admin";
  const trace = [];
  try {
    if (provider === "linkedin") {
      const kind = st.kind === "page" ? "page" : "profile";
      const tok = await liExchange(kind, url.searchParams.get("code") || "", redirectUri(request, "linkedin"), trace);
      const expiresAt = Date.now() + (tok.expires_in || 5184000) * 1000;
      const common = { token: tok.access_token, refreshToken: tok.refresh_token || null, expiresAt, refreshExpiresAt: tok.refresh_token_expires_in ? Date.now() + tok.refresh_token_expires_in * 1000 : null };
      if (kind === "profile") {
        const me = await liMe(tok.access_token, trace);
        await saveAccount({ platform: "linkedin_person", external_id: me.sub, name: me.name || "LinkedIn profile", ...common }, actor);
        return donePage(true, `Connected your LinkedIn profile (${me.name || "you"}).`);
      }
      const orgs = await liAdminOrgs(tok.access_token, trace);
      if (!orgs.length) return donePage(false, "Signed in, but LinkedIn returned no page you administer. Check that you're a super admin of the Bidder Experts page and that the Community Management API is approved for the page app.");
      for (const o of orgs) await saveAccount({ platform: "linkedin_org", external_id: o.id, name: o.name, username: o.vanity, ...common }, actor);
      return donePage(true, `Connected LinkedIn page: ${orgs.map((o) => o.name).join(", ")}.`);
    }
    const user = await metaExchange(url.searchParams.get("code") || "", redirectUri(request, "meta"), trace);
    const pages = await metaPages(user.token, trace);
    if (!pages.length) return donePage(false, "Signed in, but Facebook returned no pages. Make sure you ticked your page (and its Instagram account) in the Facebook dialog.");
    const names = [];
    for (const p of pages) {
      // Page tokens made from a long-lived user token don't expire on a date; Meta can still revoke them.
      await saveAccount({ platform: "facebook_page", external_id: p.id, name: p.name, token: p.access_token, meta: { tasks: p.tasks || [] } }, actor);
      names.push(p.name);
      const ig = p.instagram_business_account;
      if (ig && ig.id) {
        const igName = ig.username ? `@${ig.username}` : ig.name || "Instagram";
        await saveAccount({ platform: "instagram", external_id: ig.id, name: igName, username: ig.username, token: p.access_token, meta: { page: p.id } }, actor);
        names.push(igName);
      }
    }
    const noIg = !pages.some((p) => p.instagram_business_account && p.instagram_business_account.id);
    return donePage(true, `Connected: ${names.join(", ")}.${noIg ? " No Instagram Business account is linked to these pages yet (see the setup guide)." : ""}`);
  } catch (e) {
    await activity("error", `${name} connect failed: ${String((e && e.message) || e).slice(0, 600)} [${trace.join(" · ")}]`, { action: "connect", actor });
    return donePage(false, `${name} connect failed. Details are in the Activity tab.`);
  }
}
