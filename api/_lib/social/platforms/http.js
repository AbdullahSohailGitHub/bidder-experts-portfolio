// HTTP helpers for the platform APIs. Every call is noted in a short trace for the Activity log.
//
// Error kinds decide what the publisher does next:
//   retry   network error or HTTP 5xx before the post itself was sent  -> automatic retry (5, 15, 45 min)
//   fatal   the platform said no (HTTP 4xx) or something is missing    -> Failed, no retry
//   unclear the call that makes the post public may or may not have gone through -> Needs check, never retried
export class PlatformError extends Error {
  constructor(message, kind = "fatal", status) {
    super(message);
    this.kind = kind;
    this.status = status;
  }
}

function redact(s) {
  return String(s || "").replace(/access_token=[^&\s"]+/g, "access_token=***").replace(/"access_token"\s*:\s*"[^"]+"/g, '"access_token":"***"');
}

export function makeCaller(trace) {
  async function call(url, init) {
    const { label, timeoutMs = 120000, ...rest } = init;
    let res;
    try {
      res = await fetch(url, { ...rest, signal: AbortSignal.timeout(timeoutMs) });
    } catch (e) {
      trace.push(`${label}: no response (${e && e.name === "TimeoutError" ? "timed out" : "network error"})`);
      throw new PlatformError(`${label}: no response from the platform (${(e && e.message) || e}).`, "retry");
    }
    if (!res.ok) {
      let body = "";
      try { body = redact((await res.text()).slice(0, 500)); } catch (e) {}
      trace.push(`${label}: HTTP ${res.status}`);
      let hint = "";
      if (res.status === 401) hint = " The connection expired or was revoked. Reconnect the account on the Accounts tab.";
      if (res.status === 403) hint = " The app lacks permission for this. Check the app's approved products and your page role.";
      const err = new PlatformError(`${label} failed (HTTP ${res.status}).${hint} ${body}`.trim(), res.status >= 500 ? "retry" : "fatal", res.status);
      if (res.status === 401 || /"code"\s*:\s*190\b/.test(body)) err.reconnect = true;
      throw err;
    }
    trace.push(`${label}: HTTP ${res.status}`);
    return res;
  }
  async function json(url, init) {
    const r = await call(url, init);
    const t = await r.text();
    try { return t ? JSON.parse(t) : {}; } catch (e) { return {}; }
  }
  return { call, json };
}

// Runs the call that makes a post public. Saves a marker first, so if the server stops half-way the
// publisher knows the post may already be out and marks it Needs check instead of sending it again.
export async function finalCall(ctx, fn) {
  ctx.stage.finalSent = Date.now();
  await ctx.saveStage(ctx.stage);
  try {
    return await fn();
  } catch (e) {
    if (e instanceof PlatformError && (e.status === undefined || e.status >= 500)) {
      throw new PlatformError(`${e.message} The post may or may not have gone out, so it won't be retried automatically. Check the page, then mark it Published or send it again.`, "unclear", e.status);
    }
    throw e;
  }
}
