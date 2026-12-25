// Facebook Page and Instagram Business publishing through the Graph API (adapted from the reference app).
// Instagram and Facebook download media from its public https address (Vercel Blob).
import { env } from "../env.js";
import { readBytes } from "../storage.js";
import { makeCaller, finalCall, PlatformError } from "./http.js";

const G = () => `https://graph.facebook.com/${env.meta.version}`;
const GV = () => `https://graph-video.facebook.com/${env.meta.version}`;

export const META_SCOPES = [
  "pages_show_list", "pages_read_engagement", "pages_manage_posts", "publish_video",
  "instagram_basic", "instagram_content_publish", "business_management"
];

export function metaAuthorizeUrl(state, redirectUri) {
  const u = new URL(`https://www.facebook.com/${env.meta.version}/dialog/oauth`);
  u.searchParams.set("client_id", env.meta.appId);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("response_type", "code");
  if (env.meta.loginConfigId) u.searchParams.set("config_id", env.meta.loginConfigId);
  else u.searchParams.set("scope", META_SCOPES.join(","));
  return u.toString();
}

// Returns a long-lived user token (about 60 days) and its expiry.
export async function metaExchange(code, redirectUri, trace = []) {
  const { json } = makeCaller(trace);
  const q = new URLSearchParams({ client_id: env.meta.appId, client_secret: env.meta.appSecret, redirect_uri: redirectUri, code });
  const short = await json(`${G()}/oauth/access_token?${q}`, { label: "Meta token exchange" });
  const q2 = new URLSearchParams({ grant_type: "fb_exchange_token", client_id: env.meta.appId, client_secret: env.meta.appSecret, fb_exchange_token: short.access_token });
  const long = await json(`${G()}/oauth/access_token?${q2}`, { label: "Meta long-lived token" });
  return { token: long.access_token, expiresAt: long.expires_in ? Date.now() + long.expires_in * 1000 : null };
}

export async function metaPages(userToken, trace = []) {
  const { json } = makeCaller(trace);
  const fields = "id,name,access_token,tasks,instagram_business_account{id,username,name}";
  const r = await json(`${G()}/me/accounts?fields=${encodeURIComponent(fields)}&limit=100&access_token=${encodeURIComponent(userToken)}`, { label: "Facebook page list" });
  return r.data || [];
}

function form(fields) { return new URLSearchParams(fields); }
function sortSlides(media) { return media.filter((m) => m.role === "slide").sort((a, b) => a.sort - b.sort); }

/* ---------- Facebook Page ---------- */
export async function publishFacebook(ctx) {
  const { post, media, account, token, caption, stage } = ctx;
  const api = makeCaller(ctx.trace);
  const page = account.external_id;
  const main = media.find((m) => m.role === "main");
  const thumb = media.find((m) => m.role === "thumbnail");
  const slides = sortSlides(media);
  const images = post.kind === "document" ? slides : post.kind === "image" ? (slides.length ? slides : main ? [main] : []) : [];
  const link = (id) => (id ? `https://www.facebook.com/${id}` : null);

  if (post.kind === "text") {
    const r = await finalCall(ctx, () => api.json(`${G()}/${page}/feed`, { method: "POST", body: form({ message: caption, access_token: token }), label: "Facebook post" }));
    return { done: true, remoteId: r.id, remoteUrl: link(r.id) };
  }

  if (post.kind === "video") {
    if (!main) throw new PlatformError("No video file on this post.", "fatal");
    // Facebook fetches the video itself from file_url, so the server never holds the whole file.
    const fd = new FormData();
    fd.set("access_token", token);
    fd.set("description", caption);
    fd.set("title", String(post.title).slice(0, 250));
    fd.set("file_url", main.url);
    if (thumb) fd.set("thumb", new Blob([new Uint8Array(await readBytes(thumb.url))], { type: thumb.mime }), thumb.filename);
    const r = await finalCall(ctx, () => api.json(`${GV()}/${page}/videos`, { method: "POST", body: fd, label: "Facebook video post", timeoutMs: 240000 }));
    return { done: true, remoteId: r.id, remoteUrl: r.id ? `https://www.facebook.com/${page}/videos/${r.id}` : null };
  }

  if (!images.length) throw new PlatformError("Facebook needs an image, slides or a video for this post.", "fatal");
  if (images.length === 1) {
    const r = await finalCall(ctx, () => api.json(`${G()}/${page}/photos`, { method: "POST", body: form({ url: images[0].url, caption, access_token: token }), label: "Facebook photo post" }));
    return { done: true, remoteId: r.post_id || r.id, remoteUrl: link(r.post_id || r.id) };
  }
  // Several images: upload each one unpublished, then one post with all of them (attached_media).
  stage.fbPhotos = stage.fbPhotos || [];
  for (let i = stage.fbPhotos.length; i < images.length; i++) {
    const r = await api.json(`${G()}/${page}/photos`, { method: "POST", body: form({ url: images[i].url, published: "false", access_token: token }), label: `Facebook image ${i + 1} upload` });
    stage.fbPhotos.push(r.id);
    await ctx.saveStage(stage);
  }
  const f = { message: caption, access_token: token };
  stage.fbPhotos.forEach((id, i) => { f[`attached_media[${i}]`] = JSON.stringify({ media_fbid: id }); });
  const r = await finalCall(ctx, () => api.json(`${G()}/${page}/feed`, { method: "POST", body: form(f), label: "Facebook multi-photo post" }));
  return { done: true, remoteId: r.id, remoteUrl: link(r.id) };
}

/* ---------- Instagram ---------- */
async function containerStatus(api, id, token) {
  const r = await api.json(`${G()}/${id}?fields=status_code,status&access_token=${encodeURIComponent(token)}`, { label: "Instagram media status" });
  if (r.status_code === "ERROR") throw new PlatformError(`Instagram could not process the media: ${r.status || "unknown error"}`, "fatal");
  if (r.status_code === "EXPIRED") throw new PlatformError("The Instagram media container expired before publishing.", "fatal");
  return r.status_code;
}

export async function publishInstagram(ctx) {
  const { post, media, account, token, caption, stage } = ctx;
  const api = makeCaller(ctx.trace);
  const ig = account.external_id;
  const main = media.find((m) => m.role === "main");
  const thumb = media.find((m) => m.role === "thumbnail");
  const slides = sortSlides(media);

  if (!stage.container) {
    let id;
    if (post.kind === "video") {
      if (!main) throw new PlatformError("No video file on this post.", "fatal");
      const f = { media_type: "REELS", video_url: main.url, caption, share_to_feed: "true", access_token: token };
      if (thumb) f.cover_url = thumb.url;
      id = (await api.json(`${G()}/${ig}/media`, { method: "POST", body: form(f), label: "Instagram reel container" })).id;
    } else if (post.kind === "document" || slides.length > 1) {
      if (slides.length < 2) throw new PlatformError("An Instagram carousel needs at least 2 slide images.", "fatal");
      stage.children = stage.children || [];
      for (let i = stage.children.length; i < Math.min(slides.length, 10); i++) {
        const c = await api.json(`${G()}/${ig}/media`, { method: "POST", body: form({ image_url: slides[i].url, is_carousel_item: "true", access_token: token }), label: `Instagram slide ${i + 1}` });
        stage.children.push(c.id);
        await ctx.saveStage(stage);
      }
      id = (await api.json(`${G()}/${ig}/media`, { method: "POST", body: form({ media_type: "CAROUSEL", children: stage.children.join(","), caption, access_token: token }), label: "Instagram carousel container" })).id;
    } else {
      const img = slides[0] || main;
      if (!img) throw new PlatformError("Instagram needs an image or a video.", "fatal");
      id = (await api.json(`${G()}/${ig}/media`, { method: "POST", body: form({ image_url: img.url, caption, access_token: token }), label: "Instagram image container" })).id;
    }
    if (!id) throw new PlatformError("Instagram returned no media container.", "retry");
    stage.container = id;
    await ctx.saveStage(stage);
    await ctx.note("Instagram media container created.");
  }

  const st = await containerStatus(api, stage.container, token);
  if (st !== "FINISHED") {
    stage.waits = (stage.waits || 0) + 1;
    await ctx.saveStage(stage);
    if (stage.waits > 30) throw new PlatformError("Instagram was still processing the media after about an hour.", "fatal");
    return { done: false, waitMs: 60000, note: `Instagram is processing the media (${String(st || "in progress").toLowerCase()}).` };
  }
  const pub = await finalCall(ctx, () => api.json(`${G()}/${ig}/media_publish`, { method: "POST", body: form({ creation_id: stage.container, access_token: token }), label: "Instagram publish" }));
  let url = null;
  try { url = (await api.json(`${G()}/${pub.id}?fields=permalink&access_token=${encodeURIComponent(token)}`, { label: "Instagram link" })).permalink || null; } catch (e) {}
  return { done: true, remoteId: pub.id, remoteUrl: url };
}
