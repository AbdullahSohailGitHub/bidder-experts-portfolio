import { env } from "../env.js";
import { publishLinkedIn } from "./linkedin.js";
import { publishFacebook, publishInstagram } from "./meta.js";
import { PlatformError } from "./http.js";

// Test mode (MOCK_PLATFORMS=true): runs every step of the publisher without calling LinkedIn or Meta.
// Put [fail-test] in a caption to try a retryable error, [unclear-test] to try a "Needs check" outcome.
async function publishMock(ctx) {
  ctx.trace.push("Test mode: no call was made to the platform");
  if (ctx.caption.includes("[fail-test]")) throw new PlatformError("Test mode: pretend network error.", "retry");
  if ((ctx.post.kind === "video" || ctx.post.kind === "document") && !ctx.stage.mockProcessed) {
    ctx.stage.mockProcessed = true;
    await ctx.saveStage(ctx.stage);
    return { done: false, waitMs: 1000, note: "Test mode: pretending the platform is processing the file." };
  }
  if (ctx.caption.includes("[unclear-test]")) {
    ctx.stage.finalSent = Date.now();
    await ctx.saveStage(ctx.stage);
    throw new PlatformError("Test mode: pretend the publish call timed out after it was sent.", "unclear");
  }
  return { done: true, remoteId: `test-${ctx.target.platform}-${Date.now()}`, remoteUrl: null };
}

export async function publish(ctx) {
  if (env.mock || ctx.account.is_test) {
    if (ctx.account.is_test && !env.mock) throw new PlatformError("This is a test account. Connect the real account before publishing for real.", "fatal");
    return publishMock(ctx);
  }
  switch (ctx.target.platform) {
    case "linkedin_org":
    case "linkedin_person": return publishLinkedIn(ctx);
    case "facebook_page": return publishFacebook(ctx);
    case "instagram": return publishInstagram(ctx);
    default: throw new PlatformError("Unknown platform.", "fatal");
  }
}
