// Social Scheduler rules shared by the admin page (browser) and the server.
// Limits follow the platforms' published API limits; a few are kept a little lower to stay safe.

export const PLATFORMS = [
  { id: "linkedin_org", label: "LinkedIn page", short: "LinkedIn page", color: "#0A66C2" },
  { id: "linkedin_person", label: "LinkedIn profile", short: "LinkedIn profile", color: "#4E9BEA" },
  { id: "facebook_page", label: "Facebook page", short: "Facebook", color: "#1877F2" },
  { id: "instagram", label: "Instagram", short: "Instagram", color: "#E1306C" }
];
export const PLATFORM_IDS = PLATFORMS.map((p) => p.id);
export const platformLabel = (id) => (PLATFORMS.find((p) => p.id === id) || {}).label || id;

export const KINDS = [
  { id: "video", label: "Video" },
  { id: "image", label: "Image" },
  { id: "document", label: "PDF carousel" },
  { id: "text", label: "Text only" }
];

export const CAPTION_LIMIT = { linkedin_org: 3000, linkedin_person: 3000, facebook_page: 63206, instagram: 2200 };
export const IG_MAX_HASHTAGS = 30;

const MB = 1024 * 1024;
// [allowed types, max bytes]
export const FILE_RULES = {
  linkedin: {
    image: [["image/jpeg", "image/png"], 20 * MB],
    video: [["video/mp4"], 500 * MB],
    document: [["application/pdf"], 100 * MB],
    thumbnail: [["image/jpeg", "image/png"], 10 * MB]
  },
  facebook_page: {
    image: [["image/jpeg", "image/png"], 10 * MB],
    slide: [["image/jpeg", "image/png"], 10 * MB],
    video: [["video/mp4"], 1024 * MB],
    thumbnail: [["image/jpeg", "image/png"], 10 * MB]
  },
  instagram: {
    image: [["image/jpeg"], 8 * MB],
    slide: [["image/jpeg"], 8 * MB],
    video: [["video/mp4"], 300 * MB],
    thumbnail: [["image/jpeg"], 8 * MB]
  }
};
export const UPLOAD_TYPES = ["video/mp4", "image/jpeg", "image/png", "application/pdf"];
export const UPLOAD_MAX_BYTES = 1024 * MB;

export const STATUS = {
  draft: { label: "Draft", tone: "neutral" },
  approved: { label: "Approved", tone: "lime" },
  scheduled: { label: "Scheduled", tone: "lime" },
  publishing: { label: "Publishing", tone: "amber" },
  published: { label: "Published", tone: "green" },
  failed: { label: "Failed", tone: "red" },
  needs_check: { label: "Needs check", tone: "red" }
};

// What the panel shows for a row. "approved" reads Scheduled once both publishing locks are on.
export function displayStatus(t, publishingActive) {
  if (t.status === "approved") {
    if (t.stage && t.stage !== "{}" && t.stage !== "null") return "publishing";
    return publishingActive ? "scheduled" : "approved";
  }
  return t.status;
}

export function fileRule(platform, role) {
  const fam = platform.startsWith("linkedin") ? FILE_RULES.linkedin : FILE_RULES[platform];
  return fam ? fam[role] : null;
}

function mbs(n) { return Math.round(n / MB) + " MB"; }
function niceTypes(list) { return list.map((t) => ({ "image/jpeg": "JPG", "image/png": "PNG", "video/mp4": "MP4", "application/pdf": "PDF" }[t] || t)).join(" or "); }

function checkFile(platform, role, f, what) {
  const rule = fileRule(platform, role);
  if (!rule || !f) return [];
  const out = [];
  if (rule[0].indexOf(f.mime) === -1) out.push(`${what} must be ${niceTypes(rule[0])} for ${platformLabel(platform)}.`);
  if (f.size > rule[1]) out.push(`${what} is over ${mbs(rule[1])}, the ${platformLabel(platform)} limit.`);
  return out;
}

export function hashtagCount(text) { return (String(text || "").match(/#[\p{L}\p{N}_]+/gu) || []).length; }

// Problems that would stop one platform row from publishing. Shown in the editor and checked before approval.
// post: {kind, caption}; media: [{role, mime, size, sort}]; t: {platform, caption_override, account_id}
export function checkTarget(post, media, t, opts = {}) {
  const issues = [];
  const caption = t.caption_override != null && t.caption_override !== "" ? t.caption_override : post.caption || "";
  const p = t.platform;
  const main = media.find((m) => m.role === "main");
  const thumb = media.find((m) => m.role === "thumbnail");
  const slides = media.filter((m) => m.role === "slide");
  if (PLATFORM_IDS.indexOf(p) === -1) return ["Unknown platform."];
  if (opts.requireAccount && !t.account_id) issues.push(`Connect a ${platformLabel(p)} account first (Accounts tab).`);
  if (caption.length > CAPTION_LIMIT[p]) issues.push(`${platformLabel(p)} allows ${CAPTION_LIMIT[p].toLocaleString("en-US")} characters; this caption has ${caption.length.toLocaleString("en-US")}.`);
  if (post.kind === "text" && !caption.trim()) issues.push("A text post needs a caption.");
  if (post.kind !== "text" && !main && !(post.kind === "image" && slides.length)) issues.push("Add the main file.");

  if (p === "instagram") {
    if (hashtagCount(caption) > IG_MAX_HASHTAGS) issues.push("Instagram allows 30 hashtags at most.");
    if (post.kind === "text") issues.push("Instagram can't post text only. Untick Instagram for this post.");
    if (post.kind === "video") issues.push(...checkFile(p, "video", main, "The video"), ...checkFile(p, "thumbnail", thumb, "The cover image"));
    if (post.kind === "image") (slides.length ? slides : main ? [main] : []).forEach((s, i) => issues.push(...checkFile(p, "image", s, slides.length ? `Image ${i + 1}` : "The image")));
    if (post.kind === "document") {
      if (slides.length < 2) issues.push("Instagram needs 2 to 10 JPG slides for a PDF carousel. Add the slides (or use Make slides from PDF).");
      slides.forEach((s, i) => issues.push(...checkFile(p, "slide", s, `Slide ${i + 1}`)));
    }
    if (slides.length > 10) issues.push("Instagram carousels take 10 slides at most.");
  } else if (p === "facebook_page") {
    if (post.kind === "video") issues.push(...checkFile(p, "video", main, "The video"), ...checkFile(p, "thumbnail", thumb, "The thumbnail"));
    if (post.kind === "image") (slides.length ? slides : main ? [main] : []).forEach((s, i) => issues.push(...checkFile(p, "image", s, slides.length ? `Image ${i + 1}` : "The image")));
    if (post.kind === "document") {
      if (slides.length < 1) issues.push("Facebook can't show a PDF. Add the slide images (or use Make slides from PDF).");
      slides.forEach((s, i) => issues.push(...checkFile(p, "slide", s, `Slide ${i + 1}`)));
    }
    if (slides.length > 10) issues.push("Keep Facebook posts to 10 images.");
  } else {
    if (post.kind === "video") issues.push(...checkFile(p, "video", main, "The video"), ...checkFile(p, "thumbnail", thumb, "The thumbnail"));
    if (post.kind === "image") issues.push(...checkFile(p, "image", main || slides[0], "The image"));
    if (post.kind === "document") issues.push(...checkFile(p, "document", main, "The PDF"));
  }
  return issues;
}
