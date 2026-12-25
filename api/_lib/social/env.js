// Social Scheduler settings read from Vercel environment variables. Nothing here is ever sent to the browser.
const v = (name) => String((typeof process !== "undefined" && process.env && process.env[name]) || "").trim();

export const env = {
  get appUrl() { return v("SOCIAL_APP_URL").replace(/\/+$/, ""); },
  get cronSecret() { return v("CRON_SECRET"); },
  get encryptionKey() { return v("SOCIAL_ENCRYPTION_KEY"); },
  // Lock 1 of 2: nothing is published unless this is exactly "true" (lock 2 is the switch in Settings).
  get publishingEnabled() { return v("PUBLISHING_ENABLED") === "true"; },
  // Test mode: the whole flow runs, but no call ever reaches LinkedIn or Meta.
  get mock() { return v("MOCK_PLATFORMS") === "true"; },
  get databaseUrl() { return v("DATABASE_URL") || v("TURSO_DATABASE_URL"); },
  get databaseAuthToken() { return v("DATABASE_AUTH_TOKEN") || v("TURSO_AUTH_TOKEN") || undefined; },
  get blobToken() { return v("BLOB_READ_WRITE_TOKEN"); },
  // Local development only: keep uploads on this computer instead of Vercel Blob.
  get localStorage() { return v("SOCIAL_LOCAL_STORAGE") === "1" && !v("VERCEL_ENV"); },
  linkedin: {
    get clientId() { return v("LINKEDIN_CLIENT_ID"); },
    get clientSecret() { return v("LINKEDIN_CLIENT_SECRET"); },
    get pageClientId() { return v("LINKEDIN_PAGE_CLIENT_ID"); },
    get pageClientSecret() { return v("LINKEDIN_PAGE_CLIENT_SECRET"); },
    get orgVanity() { return v("LINKEDIN_ORG_VANITY"); },
    get version() { return v("LINKEDIN_API_VERSION") || "202611"; }
  },
  meta: {
    get appId() { return v("META_APP_ID"); },
    get appSecret() { return v("META_APP_SECRET"); },
    get version() { return v("META_GRAPH_VERSION") || "v25.0"; },
    get loginConfigId() { return v("META_LOGIN_CONFIG_ID"); }
  }
};

// What the Settings page shows about the server setup (names only, never values).
export function setupChecks() {
  return {
    database: !!env.databaseUrl,
    blob: !!env.blobToken || env.localStorage,
    localUploads: env.localStorage && !env.blobToken,
    encryptionKey: env.encryptionKey.length >= 32,
    cronSecret: env.cronSecret.length >= 16,
    publishingEnabled: env.publishingEnabled,
    mock: env.mock,
    linkedinProfileApp: !!(env.linkedin.clientId && env.linkedin.clientSecret),
    linkedinPageApp: !!(env.linkedin.pageClientId && env.linkedin.pageClientSecret),
    metaApp: !!(env.meta.appId && env.meta.appSecret)
  };
}
