import "dotenv/config";
import pg from "pg";
import { drizzle, NodePgDatabase } from "drizzle-orm/node-postgres";
import * as schema from "./schema";

const { Pool } = pg;

let poolInstance: pg.Pool | null = null;
let dbInstance: NodePgDatabase<typeof schema> | null = null;
let initializedUrl: string | null = null;

export function getDatabaseUrl(): string {
  return String(process.env.DATABASE_URL || "").trim();
}

export function isDatabaseConfigured(): boolean {
  const url = getDatabaseUrl();
  return /^postgres(?:ql)?:\/\//i.test(url);
}

export function getPool(): pg.Pool | null {
  const url = getDatabaseUrl();
  if (!/^postgres(?:ql)?:\/\//i.test(url)) {
    return null;
  }

  if (poolInstance && initializedUrl === url) {
    return poolInstance;
  }

  if (poolInstance) {
    void poolInstance.end().catch(() => {});
    poolInstance = null;
    dbInstance = null;
  }

  poolInstance = new Pool({
    connectionString: url,
    max: 10,
    idleTimeoutMillis: 30000,
    connectionTimeoutMillis: 10000,
  });

  poolInstance.on("error", (err) => {
    console.error("[Database] Idle PostgreSQL client error:", err);
  });

  initializedUrl = url;
  return poolInstance;
}

export function getDb(): NodePgDatabase<typeof schema> | null {
  const pool = getPool();
  if (!pool) return null;
  if (!dbInstance) {
    dbInstance = drizzle(pool, { schema });
  }
  return dbInstance;
}

export function isUndefinedTableError(err: unknown): boolean {
  const code = (err as { code?: string } | null)?.code;
  return code === "42P01";
}

export async function closeDatabasePool(): Promise<void> {
  if (poolInstance) {
    const closing = poolInstance;
    poolInstance = null;
    dbInstance = null;
    initializedUrl = null;
    await closing.end();
  }
}

export { schema };
