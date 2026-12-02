import { Pool } from "pg";
import { env } from "../config/env.js";
import { config } from "../config/index.js";
import { logger } from "../logger/logger.js";

// Supabase's pooler has two modes on the same host:
//   :5432 session mode     — each client keeps a server connection for as long as it is
//                            connected, and the project allows only 15 at once.
//   :6543 transaction mode — a server connection is lent per transaction, so many clients
//                            share them. Built for servers that scale out (Vercel functions).
// Session mode ran out of slots in production (every Vercel instance, and a restarting
// Render instance, kept its own connections), which took sign-in and payments down. The app
// therefore always uses transaction mode. Nothing in the app needs a session: locks are
// row leases or transaction-level advisory locks (migrations included, see migrate.ts).
// DB_POOL_MODE=session keeps the URL as given.
export function appDatabaseUrl(raw: string) {
  if (process.env.DB_POOL_MODE === "session") return raw;
  try {
    const u = new URL(raw);
    if (u.hostname.endsWith(".pooler.supabase.com") && (u.port === "5432" || u.port === "")) {
      u.port = "6543";
      return u.toString();
    }
  } catch {
    // Not a URL we can read: use it as given.
  }
  return raw;
}

const url = appDatabaseUrl(env.DATABASE_URL);
// Each Vercel instance keeps only a few connections; an always-on server keeps more.
const max = process.env.VERCEL ? Math.min(env.PG_POOL_MAX, 3) : env.PG_POOL_MAX;

export const pool = new Pool({
  connectionString: url,
  max,
  idleTimeoutMillis: 10_000,
  connectionTimeoutMillis: 10_000,
  ssl: config.PG_SSL ? { rejectUnauthorized: false } : undefined,
  statement_timeout: config.PG_STATEMENT_TIMEOUT_MS,
  query_timeout: config.PG_QUERY_TIMEOUT_MS,
});

// An idle client losing its connection (pooler restart, network) must not crash the process.
pool.on("error", (err) => logger.warn({ err: err.message }, "pg_pool_idle_client_error"));

logger.info({ transactionMode: url !== env.DATABASE_URL, max }, "pg_pool_configured");
