// SAMPLE DATA ONLY. Used to take screenshots of social.html without a login or a database.
// Lives on a preview branch that must never be merged.
(function () {
  var qs = new URLSearchParams(location.search);
  try { localStorage.setItem("be_admin_theme", qs.get("theme") === "light" ? "light" : "dark"); } catch (e) {}
  var DAY = 864e5;
  // 6 PM PKT = 13:00 UTC
  function at(y, m, d, h, mi) { return Date.UTC(y, m - 1, d, h - 5, mi || 0); }
  function thumb(label, bg, fg) {
    var svg = '<svg xmlns="http://www.w3.org/2000/svg" width="640" height="640"><rect width="640" height="640" fill="' + bg + '"/>' +
      '<circle cx="520" cy="120" r="160" fill="' + fg + '" opacity=".14"/><rect x="60" y="430" width="300" height="14" rx="7" fill="' + fg + '" opacity=".5"/>' +
      '<text x="60" y="300" font-family="Arial,sans-serif" font-weight="800" font-size="70" fill="' + fg + '">' + label.split("|")[0] + '</text>' +
      '<text x="60" y="390" font-family="Arial,sans-serif" font-weight="700" font-size="44" fill="#fff">' + (label.split("|")[1] || "") + '</text></svg>';
    return "data:image/svg+xml;utf8," + encodeURIComponent(svg);
  }
  var LIME = "#B8FF3C", DARK = "#0A0E0A";
  var posts = [
    { id: "p1", title: "Week 1 · Mon · How we win on Upwork", kind: "video", day: 28, cap: "Most agencies send 200 proposals a month and close 2.\n\nWe send 60 to 70, and every one answers the client's real problem in the first two lines. Here is the 3-step check we run before any proposal goes out.\n\n#Upwork #LeadGeneration #Freelancing", img: thumb("WIN ON|UPWORK", DARK, LIME) },
    { id: "p2", title: "Week 1 · Tue · Night-shift bidding", kind: "video", day: 29, cap: "US clients post jobs while Lahore sleeps. So our team bids at night.\n\nBeing in the first 5 proposals changes everything.", img: thumb("NIGHT|SHIFT", "#1B2A10", LIME) },
    { id: "p3", title: "Week 1 · Wed · 7 proposal mistakes (PDF)", kind: "document", day: 30, cap: "Swipe through the 7 proposal mistakes we see every week, and the fix for each one.", img: thumb("7 PROPOSAL|MISTAKES", LIME, DARK), slides: 7 },
    { id: "p4", title: "Week 1 · Thu · A client story", kind: "video", day: 31, cap: "A Shopify store owner came to us with zero replies in 3 months. Here's what changed in week one.", img: thumb("CLIENT|STORY", DARK, LIME) },
    { id: "p5", title: "Week 1 · Fri · Year in numbers", kind: "video", day: 1, cap: "2026 in numbers: 66+ contracts, a 5.0 rating and 23 months of steady work. Thank you to every client.", img: thumb("2026 IN|NUMBERS", "#16200F", LIME) }
  ];
  var targets = [], media = [];
  posts.forEach(function (p, i) {
    var y = p.day === 1 ? 2027 : 2026, m = p.day === 1 ? 1 : 12;
    var when = at(y, m, p.day, 18, 0);
    ["linkedin_org", "linkedin_person"].forEach(function (pl, j) {
      targets.push({ id: p.id + "-" + pl, post_id: p.id, platform: pl, account_id: pl === "linkedin_person" ? "acc-li" : null, caption_override: null,
        scheduled_at: when, status: "draft", attempts: 0, next_attempt_at: null, stage: null, last_error: null, remote_id: null, remote_url: null, published_at: null, updated_at: Date.now() });
    });
    if (p.kind === "video") {
      media.push({ post_id: p.id, role: "main", sort: 0, url: "", filename: "week1-" + (i + 1) + ".mp4", mime: "video/mp4", size: 18.4 * 1048576 });
      media.push({ post_id: p.id, role: "thumbnail", sort: 0, url: p.img, filename: "week1-" + (i + 1) + "-thumb.jpg", mime: "image/jpeg", size: 220000 });
    } else {
      media.push({ post_id: p.id, role: "main", sort: 0, url: "", filename: "proposal-mistakes.pdf", mime: "application/pdf", size: 3.1 * 1048576 });
      for (var s = 0; s < p.slides; s++) media.push({ post_id: p.id, role: "slide", sort: s, url: s === 0 ? p.img : thumb("SLIDE|" + (s + 1) + " of 7", s % 2 ? LIME : DARK, s % 2 ? DARK : LIME), filename: "slide-" + (s + 1) + ".jpg", mime: "image/jpeg", size: 180000 });
    }
  });
  var ALL = posts.map(function (p) {
    return { post: { id: p.id, title: p.title, caption: p.cap, kind: p.kind, doc_title: p.kind === "document" ? "7 proposal mistakes" : null, created_at: at(2026, 12, 25, 22, 0) },
      media: media.filter(function (m) { return m.post_id === p.id; }), targets: targets.filter(function (t) { return t.post_id === p.id; }) };
  });
  var state = {
    setup: { database: true, blob: true, localUploads: false, encryptionKey: true, cronSecret: true, publishingEnabled: false, mock: false, linkedinProfileApp: true, linkedinPageApp: false, metaApp: false },
    publisher: { envAllows: false, switchOn: true, mock: false, active: false, lastRun: Date.now() - 4 * 60000, lastRunSummary: { due: 0, published: 0, waiting: 0, retrying: 0, failed: 0, needsCheck: 0, active: false } },
    settings: { timezone: "Asia/Karachi", default_time: "18:00" },
    accounts: [{ id: "acc-li", platform: "linkedin_person", name: "Muhammad Abdullah Sohail", token_expires_at: at(2027, 2, 24, 1, 0), has_refresh: false, needs_reconnect: 0, is_test: 0 }],
    alerts: [],
    counts: { draft: 10 }
  };
  var activity = [
    { at: Date.now() - 4 * 60000, level: "info", action: "run", platform: null, message: "Publisher ran: nothing due.", actor: null },
    { at: at(2026, 12, 26, 1, 22), level: "warn", action: "settings", platform: null, message: "Publishing turned off in Vercel (PUBLISHING_ENABLED).", actor: null },
    { at: at(2026, 12, 26, 1, 20), level: "info", action: "settings", platform: null, message: "Lock 2 (Publishing enabled) turned on.", actor: "owner" },
    { at: at(2026, 12, 25, 23, 58), level: "info", action: "connect", platform: "linkedin_person", message: "Connected LinkedIn profile: Muhammad Abdullah Sohail.", actor: "owner" },
    { at: at(2026, 12, 25, 22, 10), level: "info", action: "seed", platform: null, message: "Added 5 week 1 posts as Drafts.", actor: "owner" },
    { at: at(2026, 12, 25, 21, 40), level: "error", action: "failed", platform: "linkedin_org", attempt: 1, http_status: 401, message: "Sample: LinkedIn page isn't connected yet.", actor: null }
  ];
  function res(obj, status) { return Promise.resolve(new Response(JSON.stringify(obj), { status: status || 200, headers: { "Content-Type": "application/json" } })); }
  var realFetch = window.fetch.bind(window);
  window.fetch = function (url, opts) {
    var u = String(url);
    if (u.indexOf("/api/admin/social") === -1) return realFetch(url, opts);
    var op = new URL(u, location.href).searchParams.get("op");
    if (op === "state") return res(state);
    if (op === "posts") {
      var q = new URL(u, location.href).searchParams; var from = Number(q.get("from")), to = Number(q.get("to"));
      var list = ALL.filter(function (p) { return !from || p.targets.some(function (t) { return t.scheduled_at >= from && t.scheduled_at < to; }); });
      return res({ posts: list });
    }
    if (op === "activity") return res({ activity: activity });
    return res({ ok: true });
  };
})();
// Debug: list anything wider than the screen (?debug=1).
if (new URLSearchParams(location.search).get("debug") === "1") setTimeout(function () {
  var out = [];
  document.querySelectorAll("#ss *").forEach(function (el) { var r = el.getBoundingClientRect(); if (r.width && r.right > window.innerWidth + 1) out.push((el.id ? "#" + el.id : "") + "." + String(el.className && el.className.baseVal !== undefined ? el.className.baseVal : el.className).replace(/ /g, ".") + " right=" + Math.round(r.right)); });
  var d = document.createElement("pre"); d.id = "debug-out"; d.textContent = "W=" + window.innerWidth + "\n" + out.slice(0, 30).join("\n"); document.body.prepend(d);
}, 2500);
