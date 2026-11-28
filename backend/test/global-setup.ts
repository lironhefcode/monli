import { execFileSync } from "node:child_process";
import { createRequire } from "node:module";
import path from "node:path";
import type { TestProject } from "vitest/node";
import { assertTestDatabase } from "./helpers/test-database.js";

// Brings the test database's schema up to date. The database itself is
// throwaway (tmpfs in docker-compose.test.yml), and tests empty the tables
// they use, so nothing needs to be reset here. DATABASE_URL comes from
// test.env in vitest.config.ts.
export default function setup(project: TestProject) {
  const databaseUrl = project.config.env.DATABASE_URL;
  assertTestDatabase(databaseUrl);

  // Run Prisma's CLI with node directly: no shell, so it works the same on Windows.
  const prismaCli = createRequire(import.meta.url).resolve("prisma/build/index.js");
  const runPrisma = (args: string[], input?: string) =>
    execFileSync(process.execPath, [prismaCli, ...args], {
      cwd: path.resolve(import.meta.dirname, ".."),
      env: { ...process.env, DATABASE_URL: databaseUrl },
      input,
      stdio: "pipe",
    });

  runPrisma(["migrate", "deploy"]);
  // Tests use fixed timestamps older than the 30-day retention window, so the
  // background retention job must not drop their chunks mid-suite.
  runPrisma(
    ["db", "execute", "--stdin", "--schema", "prisma/schema.prisma"],
    `SELECT alter_job(job_id, scheduled => FALSE)
     FROM timescaledb_information.jobs
     WHERE hypertable_name = 'metric_readings' AND proc_name = 'policy_retention';`
  );
}
