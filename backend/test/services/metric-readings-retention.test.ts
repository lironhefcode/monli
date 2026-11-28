import { beforeEach, describe, expect, it } from "vitest";
import { prisma } from "../../src/db/prisma.js";
import { resetDb, targetWithMetric } from "../helpers/db.js";

const DAY_MS = 24 * 60 * 60 * 1000;

beforeEach(async () => {
  await resetDb();
});

describe("metric_readings hypertable", () => {
  it("is partitioned into daily chunks on recorded_at", async () => {
    const [dimension] = await prisma.$queryRaw<{ column_name: string; days: number }[]>`
      SELECT column_name, (extract(epoch FROM time_interval) / 86400)::int AS days
      FROM timescaledb_information.dimensions
      WHERE hypertable_name = 'metric_readings'
    `;

    expect(dimension).toEqual({ column_name: "recorded_at", days: 1 });
  });

  it("has a retention policy that drops chunks after 30 days", async () => {
    const [job] = await prisma.$queryRaw<{ drop_after: string }[]>`
      SELECT config->>'drop_after' AS drop_after
      FROM timescaledb_information.jobs
      WHERE hypertable_name = 'metric_readings' AND proc_name = 'policy_retention'
    `;

    expect(job).toEqual({ drop_after: "30 days" });
  });

  it("dropping chunks past the window keeps only recent readings", async () => {
    const { target, metric } = await targetWithMetric();
    const now = Date.now();
    const reading = (recordedAt: number) => ({
      targetId: target.id,
      metricId: metric.id,
      value: 1,
      recordedAt: new Date(recordedAt),
    });
    await prisma.metricReading.createMany({ data: [reading(now - 31 * DAY_MS), reading(now)] });

    // The same call the retention policy makes on its schedule.
    await prisma.$queryRaw`SELECT drop_chunks('metric_readings', older_than => INTERVAL '30 days')`;

    const remaining = await prisma.metricReading.findMany({ select: { recordedAt: true } });
    expect(remaining).toEqual([{ recordedAt: new Date(now) }]);
  });
});
