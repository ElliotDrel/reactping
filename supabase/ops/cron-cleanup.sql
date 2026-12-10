-- Daily at 03:30 UTC: delete pg_cron's run history older than 7 days. pg_cron adds a row to cron.job_run_details for
-- every run and never prunes it; the every-minute invite-scan job alone adds 1,440 a day (December 10, 2026: 15,669
-- rows, 25 MB of a 36 MB database). Postgres reuses the freed space, so the table stops growing rather than shrinking.
--
-- Not a migration: local test databases have no pg_cron. Apply once to the hosted project with
-- `supabase db query --remote -f supabase/ops/cron-cleanup.sql` (see "Ops SQL" in docs/setup.md). Re-running replaces
-- the job (cron.schedule upserts by name).

select cron.schedule(
  'reactping-cron-cleanup',
  '30 3 * * *',
  $$ delete from cron.job_run_details where end_time < now() - interval '7 days' $$
);
