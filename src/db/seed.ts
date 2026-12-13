import "dotenv/config";
import { closeDatabasePool, isDatabaseConfigured, isUndefinedTableError } from "./index";
import { seedServerSyncIntoDb } from "../serverSync";
import { seedCommStateIntoDb } from "../commServer";

async function runSeed() {
  if (!isDatabaseConfigured()) {
    throw new Error("DATABASE_URL is not configured in environment.");
  }

  const adminPassword = String(process.env.ADMIN_SEED_PASSWORD || "admin1234").trim();

  try {
    const syncResult = await seedServerSyncIntoDb({ adminPassword });
    const commResult = await seedCommStateIntoDb();

    console.log(
      `[Seed] Completed: ${syncResult.slicesSeeded} state slice(s) processed, ${syncResult.backupsSeeded} backup snapshot(s) processed, ` +
        `${commResult.groups} group(s), ${commResult.notifications} notification(s), ${commResult.messages} message(s).`
    );
    console.log("[Seed] Super Admin ID: superadmin@polycables.com");
  } catch (err) {
    if (isUndefinedTableError(err)) {
      console.error('[Seed] PostgreSQL tables do not exist yet. Run "npm run db:migrate" first.');
    } else {
      console.error("[Seed] Database seed failed:", err);
    }
    process.exitCode = 1;
  } finally {
    await closeDatabasePool();
  }
}

void runSeed();
