import type { Prisma } from "@prisma/client";
import { prisma } from "../../src/db/prisma.js";
import { settleNotifications } from "../../src/services/notifications.service.js";
import { createTarget as createTargetService } from "../../src/services/targets.service.js";
import { assertTestDatabase } from "./test-database.js";

// Empties every table and restarts ids, for a clean slate per test.
export async function resetDb() {
  assertTestDatabase(process.env.DATABASE_URL);
  // The previous test's alert notifications may still be querying. TRUNCATE
  // racing those queries for table locks can deadlock.
  await settleNotifications();
  // Every table but Prisma's migration log, so new tables are covered too.
  const tables = await prisma.$queryRaw<{ tablename: string }[]>`
    SELECT tablename FROM pg_tables
    WHERE schemaname = 'public' AND tablename <> '_prisma_migrations'
  `;
  const names = tables.map(({ tablename }) => `"${tablename}"`).join(", ");
  await prisma.$executeRawUnsafe(`TRUNCATE ${names} RESTART IDENTITY CASCADE`);
}

export function createMetric(data: Partial<Prisma.MetricCreateInput> = {}) {
  return prisma.metric.create({ data: { metricKey: "cpu_utilization", unit: "%", ...data } });
}

type TemplatePolicy = Omit<Prisma.TemplateMetricUncheckedCreateInput, "templateId">;

// A template holding the given metrics, each with its policy.
export async function createTemplate(name: string, metrics: TemplatePolicy[]) {
  return prisma.template.create({
    data: { name, templateMetrics: { create: metrics } },
    include: { templateMetrics: { orderBy: { id: "asc" } } },
  });
}

// Through the service, so the target has a real API key.
export async function createTarget(name = "web-1", responsibleTeam?: string) {
  return createTargetService({ name, type: "host", responsible_team: responsibleTeam });
}

export function assignTemplate(targetId: number, templateId: number) {
  return prisma.targetTemplate.create({ data: { targetId, templateId } });
}

// A target with one metric assigned through one template, the common setup
// for reading and alert tests.
export async function targetWithMetric(
  policy: Partial<TemplatePolicy> = {},
  metric: Partial<Prisma.MetricCreateInput> = {}
) {
  const createdMetric = await createMetric(metric);
  const template = await createTemplate("Linux", [
    { metricId: createdMetric.id, condition: "gt", warningThreshold: 80, criticalThreshold: 90, ...policy },
  ]);
  const { target, apiKey } = await createTarget();
  await assignTemplate(target.id, template.id);
  return { target, apiKey, metric: createdMetric, template };
}
