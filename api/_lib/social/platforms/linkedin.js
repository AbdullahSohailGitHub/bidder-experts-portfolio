// LinkedIn: Posts API with the Images, Videos and Documents APIs (adapted from the reference app).
// Personal profile: "Share on LinkedIn" (w_member_social). Company page: Community Management API
// (w_organization_social), which LinkedIn requires on its own app.
import { env } from "../env.js";
import { linkedinCommentary } from "../caption.js";
import { readBytes } from "../storage.js";
import { makeCaller, finalCall, PlatformError } from "./http.js";

const API = "https://api.linkedin.com";
export const LI_PROFILE_SCOPES = ["openid", "profile", "w_member_social"];
export const LI_PAGE_SCOPES = ["w_organization_social", "r_organization_social", "rw_organization_admin"];

export function liCreds(kind) {
  const l = env.linkedin;
  if (kind === "page") return { id: l.pageClientId, secret: l.pageClientSecret };
  return { id: l.clientId, secret: l.clientSecret };
}

export function liAuthorizeUrl(kind, state, redirectUri) {
  const c = liCreds(kind);
  const u = new URL("https://www.linkedin.com/oauth/v2/authorization");
  u.searchParams.set("response_type", "code");
  u.searchParams.set("client_id", c.id);
  u.searchParams.set("redirect_uri", redirectUri);
  u.searchParams.set("state", state);
  u.searchParams.set("scope", (kind === "page" ? LI_PAGE_SCOPES : LI_PROFILE_SCOPES).join(" "));
  return u.toString();
}

function headers(token, extra = {}) {
  return { Authorization: `Bearer ${token}`, "LinkedIn-Version": env.linkedin.version, "X-Restli-Protocol-Version": "2.0.0", ...extra };
}

export async function liExchange(kind, code, redirectUri, trace = []) {
  const c = liCreds(kind);
  const { json } = makeCaller(trace);
  const body = new URLSearchParams({ grant_type: "authorization_code", code, redirect_uri: redirectUri, client_id: c.id, client_secret: c.secret });
  return json("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, label: "LinkedIn token exchange"
  });
}

// Only apps LinkedIn has enabled for refresh tokens get one (usually the Community Management app).
export async function liRefresh(kind, refreshToken, trace = []) {
  const c = liCreds(kind);
  const { json } = makeCaller(trace);
  const body = new URLSearchParams({ grant_type: "refresh_token", refresh_token: refreshToken, client_id: c.id, client_secret: c.secret });
  return json("https://www.linkedin.com/oauth/v2/accessToken", {
    method: "POST", headers: { "Content-Type": "application/x-www-form-urlencoded" }, body, label: "LinkedIn token refresh"
  });
}

export async function liMe(token, trace = []) {
  const { json } = makeCaller(trace);
  return json(`${API}/v2/userinfo`, { headers: { Authorization: `Bearer ${token}` }, label: "LinkedIn profile lookup" });
}

// Pages where the signed-in member is an administrator.
export async function liAdminOrgs(token, trace = []) {
  const { json } = makeCaller(trace);
  const out = [];
  try {
    const acl = await json(`${API}/rest/organizationAcls?q=roleAssignee&role=ADMINISTRATOR&state=APPROVED`, { headers: headers(token), label: "LinkedIn page admin lookup" });
    for (const el of acl.elements || []) {
      const urn = el.organization || el.organizationTarget || "";
      const id = String(urn).split(":").pop();
      if (!id) continue;
      try {
        const org = await json(`${API}/rest/organizations/${id}`, { headers: headers(token), label: "LinkedIn page lookup" });
        out.push({ id, name: org.localizedName || `Page ${id}`, vanity: org.vanityName });
      } catch (e) { out.push({ id, name: `Page ${id}` }); }
    }
  } catch (e) {}
  if (!out.length && env.linkedin.orgVanity) {
    try {
      const r = await json(`${API}/rest/organizations?q=vanityName&vanityName=${encodeURIComponent(env.linkedin.orgVanity)}`, { headers: headers(token), label: "LinkedIn page lookup by name" });
      for (const org of r.elements || []) out.push({ id: String(org.id), name: org.localizedName, vanity: org.vanityName });
    } catch (e) {}
  }
  return out;
}

async function initUpload(api, token, kind, body, label) {
  const r = await api.json(`${API}/rest/${kind}?action=initializeUpload`, {
    method: "POST", headers: headers(token, { "Content-Type": "application/json" }), body: JSON.stringify({ initializeUploadRequest: body }), label
  });
  if (!r.value) throw new PlatformError(`${label}: LinkedIn sent no upload address.`, "retry");
  return r.value;
}

async function assetStatus(api, token, urn) {
  const kind = urn.includes(":video:") ? "videos" : urn.includes(":document:") ? "documents" : "images";
  const r = await api.json(`${API}/rest/${kind}/${encodeURIComponent(urn)}`, { headers: headers(token), label: "LinkedIn media status" });
  return r.status || "AVAILABLE";
}

const PART_BUDGET_MS = 170000; // stop uploading video parts after this, carry on next run

export async function publishLinkedIn(ctx) {
  const { post, media, account, token, stage } = ctx;
  const api = makeCaller(ctx.trace);
  const owner = account.platform === "linkedin_org" ? `urn:li:organization:${account.external_id}` : `urn:li:person:${account.external_id}`;
  const main = media.find((m) => m.role === "main") || (post.kind === "image" ? media.find((m) => m.role === "slide") : null);
  const thumb = media.find((m) => m.role === "thumbnail");

  if (post.kind !== "text" && !stage.media) {
    if (!main) throw new PlatformError("No media file on this post.", "fatal");
    if (post.kind === "image" || post.kind === "document") {
      const kind = post.kind === "image" ? "images" : "documents";
      const v = await initUpload(api, token, kind, { owner }, `LinkedIn ${post.kind === "image" ? "image" : "document"} upload start`);
      const data = await readBytes(main.url);
      await api.call(v.uploadUrl, { method: "PUT", headers: { Authorization: `Bearer ${token}` }, body: new Uint8Array(data), label: "LinkedIn file upload", timeoutMs: 240000 });
      stage.media = v.image || v.document;
      await ctx.saveStage(stage);
    } else {
      // Video: parts of about 4 MB each. Progress is saved after every part, so a big file
      // can continue in the next scheduler run instead of starting over.
      if (!stage.video) {
        const v = await initUpload(api, token, "videos", { owner, fileSizeBytes: main.size, uploadCaptions: false, uploadThumbnail: !!thumb }, "LinkedIn video upload start");
        stage.video = { urn: v.video, uploadToken: v.uploadToken || "", parts: v.uploadInstructions || [], thumbUrl: v.thumbnailUploadUrl || null, etags: [] };
        await ctx.saveStage(stage);
      }
      const sv = stage.video;
      const started = Date.now();
      for (let i = sv.etags.length; i < sv.parts.length; i++) {
        if (Date.now() - started > PART_BUDGET_MS) return { done: false, waitMs: 1000, note: `Uploaded ${i} of ${sv.parts.length} video parts to LinkedIn.` };
        const part = sv.parts[i];
        const chunk = await readBytes(main.url, [part.firstByte, part.lastByte]);
        const r = await api.call(part.uploadUrl, { method: "PUT", headers: { "Content-Type": "application/octet-stream" }, body: new Uint8Array(chunk), label: `LinkedIn video part ${i + 1}/${sv.parts.length}`, timeoutMs: 240000 });
        const etag = (r.headers.get("etag") || "").replace(/"/g, "");
        if (!etag) throw new PlatformError("LinkedIn video upload: no part id returned.", "retry");
        sv.etags.push(etag);
        await ctx.saveStage(stage);
      }
      if (thumb && sv.thumbUrl && !sv.thumbDone) {
        await api.call(sv.thumbUrl, { method: "PUT", headers: { "media-type-family": "STILLIMAGE", "Content-Type": "application/octet-stream" }, body: new Uint8Array(await readBytes(thumb.url)), label: "LinkedIn video thumbnail upload" });
        sv.thumbDone = true;
        await ctx.saveStage(stage);
      }
      await api.call(`${API}/rest/videos?action=finalizeUpload`, {
        method: "POST", headers: headers(token, { "Content-Type": "application/json" }),
        body: JSON.stringify({ finalizeUploadRequest: { video: sv.urn, uploadToken: sv.uploadToken, uploadedPartIds: sv.etags } }),
        label: "LinkedIn video upload finish"
      });
      stage.media = sv.urn;
      await ctx.saveStage(stage);
    }
    await ctx.note(`Uploaded media to LinkedIn.`);
  }

  if (stage.media && post.kind !== "image") {
    const st = await assetStatus(api, token, stage.media);
    if (st === "PROCESSING_FAILED") {
      delete stage.media; delete stage.video;
      await ctx.saveStage(stage);
      throw new PlatformError("LinkedIn could not process the file (check the format and size).", "fatal");
    }
    if (st !== "AVAILABLE") {
      stage.waits = (stage.waits || 0) + 1;
      await ctx.saveStage(stage);
      if (stage.waits > 30) throw new PlatformError("LinkedIn was still processing the file after about an hour.", "fatal");
      return { done: false, waitMs: 60000, note: `LinkedIn is processing the file (${String(st).toLowerCase()}).` };
    }
  }

  const body = {
    author: owner,
    commentary: linkedinCommentary(ctx.caption),
    visibility: "PUBLIC",
    distribution: { feedDistribution: "MAIN_FEED", targetEntities: [], thirdPartyDistributionChannels: [] },
    lifecycleState: "PUBLISHED",
    isReshareDisabledByAuthor: false
  };
  if (stage.media) {
    body.content = { media: { id: stage.media } };
    if (post.kind === "document" || post.kind === "video") body.content.media.title = String(post.doc_title || post.title).slice(0, 200);
  }
  const r = await finalCall(ctx, () => api.call(`${API}/rest/posts`, {
    method: "POST", headers: headers(token, { "Content-Type": "application/json" }), body: JSON.stringify(body), label: "LinkedIn post"
  }));
  const id = r.headers.get("x-restli-id") || r.headers.get("x-linkedin-id") || "";
  return { done: true, remoteId: id || "ok", remoteUrl: id ? `https://www.linkedin.com/feed/update/${id}/` : null };
}
