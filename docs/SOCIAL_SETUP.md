# Social Scheduler setup

The Social Scheduler lives in the admin panel at **Admin → Marketing → Social Scheduler** (page `/social`). Only Owner and Full access logins can open it. You upload a post once, pick platforms and a time (Asia/Karachi), approve each platform row, and the publisher sends it through the official LinkedIn and Meta APIs. No browser automation.

Do the steps in this order. Steps 1 to 3 take about 30 minutes; LinkedIn's company page approval can take days or weeks.

---

## 1. Database, file storage and secrets (Vercel)

1. **Database (Turso).** Vercel → your project → **Storage** → **Create Database** → **Turso** (Marketplace, free plan) → connect it to the project for Production and Preview. Vercel adds `TURSO_DATABASE_URL` and `TURSO_AUTH_TOKEN`.
   Or make a free database on turso.tech and add `DATABASE_URL` (`libsql://…`) and `DATABASE_AUTH_TOKEN` yourself. The tables are created the first time the scheduler runs (`db/migrations/001_social_scheduler.sql`).
2. **File storage (Vercel Blob).** **Storage** → **Create** → **Blob** → connect it to the project. Vercel adds `BLOB_READ_WRITE_TOKEN`. Instagram and Facebook download media from these public Blob addresses. Each file's address has a long random part, so it can't be guessed.
3. **Secrets.** Vercel → **Settings → Environment Variables**, add:
   - `SOCIAL_ENCRYPTION_KEY`: 64 hex characters (`openssl rand -hex 32`). Encrypts LinkedIn and Meta tokens (AES-256-GCM). If you change it later, reconnect the accounts.
   - `CRON_SECRET`: another long random string. Protects the publisher's timer address.
   - `PUBLISHING_ENABLED=false` and `MOCK_PLATFORMS=true` to start in test mode.
   - `SOCIAL_APP_URL=https://www.bidderexperts.com`
4. **Previews.** `ADMIN_SESSION_SECRET` is set for Production only, so admin login doesn't work on preview links. To try a preview, add `ADMIN_SESSION_SECRET` (and the scheduler keys above) to the Preview environment too.
5. Redeploy.

See `.env.example` for the full list.

## 2. The timer (every 5 minutes)

The publisher runs whenever `/api/social/cron` is called with the header `Authorization: Bearer <CRON_SECRET>`.

- **Vercel Hobby (free):** Vercel's own cron runs only once a day there, and a 5-minute schedule in `vercel.json` makes the deploy fail. Use a free outside timer instead. On cron-job.org: **Create cronjob** → URL `https://www.bidderexperts.com/api/social/cron` → every 5 minutes → **Advanced → Headers** → `Authorization` = `Bearer <your CRON_SECRET>`. Keep "Save responses" on to see each run's summary.
- **Vercel Pro:** add to `vercel.json`: `"crons": [{ "path": "/api/social/cron", "schedule": "*/5 * * * *" }]`. Vercel sends the `CRON_SECRET` header by itself.

The Settings tab also has **Run the publisher now**, and shows the last run.

## 3. Try it end to end in test mode

1. Admin → Social Scheduler → **Accounts** → **Add test accounts** (only shown while `MOCK_PLATFORMS=true`).
2. **Settings → Week 1 posts** → choose the `seed/week1` folder from the reference zip. The 5 posts (Mon 28 Dec to Fri 1 Jan 2027, 6 PM PKT) are uploaded and added as Drafts for the LinkedIn page and your LinkedIn profile.
3. Make a post a few minutes ahead (or edit one), press **Approve** on each platform row.
4. Set `PUBLISHING_ENABLED=true` in Vercel, redeploy, then turn on **Publishing enabled** in Settings.
5. Wait for the timer (or press **Run the publisher now**). Rows move Scheduled → Publishing → Published. Nothing is sent anywhere.
   - Put `[fail-test]` in a caption to see the automatic retries (5, 15, 45 minutes).
   - Put `[unclear-test]` to see **Needs check**.
6. When you're done: turn the switch off, disconnect the test accounts, set `MOCK_PLATFORMS=false`, redeploy.

## 4. LinkedIn (two apps)

LinkedIn wants the Community Management API (company page posting) on an app of its own, so there are two apps. Both need the Bidder Experts LinkedIn page, and a page **super admin** verifies each one.

You'll need a **privacy policy URL** for both apps (and for Meta). Use `https://www.bidderexperts.com/privacy`. For Meta's **Data deletion instructions URL**, use `https://www.bidderexperts.com/privacy#data-deletion`.

**Redirect URL for both apps:** `https://www.bidderexperts.com/api/social/oauth/linkedin/callback`

### App 1: your personal profile (works the same day)
1. linkedin.com/developers → **Create app**. LinkedIn Page: Bidder Experts. Add the privacy policy URL and a logo.
2. **Settings → Verify**: the page super admin opens the link and approves.
3. **Products**: add **Sign In with LinkedIn using OpenID Connect** and **Share on LinkedIn** (scope `w_member_social`).
4. **Auth**: add the redirect URL above.
5. Copy **Client ID** and **Client Secret** into `LINKEDIN_CLIENT_ID` and `LINKEDIN_CLIENT_SECRET`. Redeploy.
6. Social Scheduler → Accounts → **Connect LinkedIn profile**.

LinkedIn profile sign-ins last 60 days and this product gives no refresh token. The Accounts tab shows the end date and warns a week before; press **Reconnect** (about 10 seconds).

### App 2: the Bidder Experts company page (needs LinkedIn's approval)
1. Create a second app the same way (for example "Bidder Experts Page Publisher") and verify it with the page.
2. **Products → Community Management API → Request access** (Development tier). Use case: page management, "We schedule and publish posts to our own company page, Bidder Experts, from our internal admin tool." LinkedIn asks for the legal business name, registered address, website and a business email on your own domain (not Gmail).
3. Add the same redirect URL under **Auth**.
4. Wait for approval. If it's rejected you can't reapply on the same app; make a new app and request again.
5. When approved: copy its keys into `LINKEDIN_PAGE_CLIENT_ID` and `LINKEDIN_PAGE_CLIENT_SECRET`, redeploy, then Accounts → **Connect LinkedIn page** (scopes `w_organization_social`, `r_organization_social`, `rw_organization_admin`). If LinkedIn gives this app refresh tokens, the scheduler renews the connection by itself before it runs out.

## 5. Facebook page and Instagram

1. **Facebook page:** you need to be an admin of the Bidder Experts Facebook page.
2. **Instagram to a Business account linked to the page:**
   - Instagram app → profile → **☰** → **Settings and privacy** → **Account type and tools** → **Switch to professional account** → pick **Business**.
   - Link it to the Facebook page: Facebook page → **Settings** → **Linked accounts** → **Instagram** → **Connect account** (or in Meta Business Suite → **Settings** → **Instagram accounts**).
3. developers.facebook.com → **My Apps → Create app**. Choose the use cases **Manage everything on your Page** and **Manage messaging & content on Instagram** (app type **Business** if asked). Connect it to your business portfolio if asked.
4. Permissions the app needs: `pages_show_list`, `pages_read_engagement`, `pages_manage_posts`, `publish_video`, `instagram_basic`, `instagram_content_publish`, `business_management`.
5. **Facebook Login** (or **Facebook Login for Business**) → **Settings** → Valid OAuth Redirect URIs: `https://www.bidderexperts.com/api/social/oauth/meta/callback`.
   With Facebook Login for Business, create a **Configuration** (User access token, the permissions above) and put its ID in `META_LOGIN_CONFIG_ID`.
6. **App settings → Basic:** copy App ID and App Secret into `META_APP_ID` and `META_APP_SECRET`, add the privacy policy URL. Redeploy.
7. Leave the app in **Development** mode: an app's own admins can post to their own page and Instagram without App Review. App Review is only needed if other people will use the app.
8. Accounts → **Connect Facebook/Instagram**, and tick the page and the Instagram account in the Facebook dialog. Page connections made this way don't run out on a date, but changing your Facebook password or removing the app ends them; the panel then asks you to reconnect.

## 6. Go live

1. Open each post, check the preview and captions, and press **Approve** on each platform row. Editing an approved row sends it back to Draft.
2. `PUBLISHING_ENABLED=true` in Vercel (lock 1) and the **Publishing enabled** switch in Settings (lock 2). Both must be on.
3. To stop everything at once, turn the switch off.

## How publishing works

- Every few minutes the publisher takes approved rows whose time has come and locks each one, so a row can never be sent twice at the same time.
- Media is uploaded to the platform; for LinkedIn and Instagram videos it waits while the platform processes them, checking again on each run. Big LinkedIn videos upload in parts and carry on in the next run if needed.
- **Retries:** only network errors and HTTP 5xx while uploading, 3 times (after 5, 15 and 45 minutes). Then the row is **Failed** and shows the error. A 4xx answer (for example a permission problem) fails straight away.
- **Needs check:** if the call that makes the post public times out or gets no clear answer, the post may already be live, so it's never retried automatically. Check the page, then press **It went out** (paste the link) or **It didn't, send again**.
- The **Activity** tab lists every attempt, the platform's HTTP answers (tokens removed), retries, approvals, edits and connections.

## Limits checked before you approve

| | LinkedIn | Facebook | Instagram |
|---|---|---|---|
| Caption | 3,000 characters | 63,206 | 2,200, 30 hashtags |
| Image | JPG or PNG, 20 MB | JPG or PNG, 10 MB | JPG only, 8 MB |
| Video | MP4, 500 MB | MP4, 1 GB | MP4 Reel, 300 MB, JPG cover |
| PDF carousel | PDF up to 100 MB | JPG slides (1 to 10) | JPG slides (2 to 10) |
| Text only | Yes | Yes | No |

**Make slides from PDF** in the editor turns the PDF's pages into JPG slides in your browser (first 10 pages).
