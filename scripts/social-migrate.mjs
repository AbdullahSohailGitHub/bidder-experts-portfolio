// Applies the Social Scheduler's database migrations (db/migrations/*.sql) to the database in DATABASE_URL.
// The server also does this by itself the first time it runs, so this is optional.
// Usage:  DATABASE_URL=libsql://... DATABASE_AUTH_TOKEN=... node scripts/social-migrate.mjs
import { migrate, migrationFiles } from "../api/_lib/social/db.js";

const applied = await migrate();
console.log(applied.length ? `Applied: ${applied.join(", ")}` : `Up to date (${migrationFiles().join(", ")}).`);
