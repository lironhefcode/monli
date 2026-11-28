CREATE EXTENSION IF NOT EXISTS timescaledb;

-- Every unique constraint on a hypertable must include the partition column.
ALTER TABLE "metric_readings" DROP CONSTRAINT "metric_readings_pkey";
ALTER TABLE "metric_readings" ADD CONSTRAINT "metric_readings_pkey" PRIMARY KEY ("id", "recorded_at");

-- One chunk per day. No default recorded_at index: idx_readings_target_metric_time
-- already covers our queries, and an index Prisma doesn't know about would
-- show up as schema drift.
SELECT create_hypertable(
    'metric_readings',
    by_range('recorded_at', INTERVAL '1 day'),
    create_default_indexes => FALSE,
    migrate_data => TRUE
);

-- A background job drops whole chunks once all their rows are past 30 days.
SELECT add_retention_policy('metric_readings', drop_after => INTERVAL '30 days', if_not_exists => TRUE);
