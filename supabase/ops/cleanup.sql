-- Daily at 03:30 UTC: delete logs older than 30 days, the one retention period for everything logged here: the ops
-- log (reactping_slack.ops_events, alerts and runs alike), the hourly reaction outcome counts
-- (reactping_slack.reaction_outcomes, read over at most 7 days), the invitation attempt log
-- (reactping_slack.invite_log), and pg_cron's run history
-- (cron.job_run_details). pg_cron adds a row per run and never prunes it (December 10, 2026: 15,669 rows, 25 MB of a
-- 36 MB database). Supabase can't turn that history off: cron.log_run takes effect only on a server restart and isn't
-- one of the settings Supabase lets you change. Postgres reuses the freed space, so tables stop growing, not shrink.
--
-- Not a migration: local test databases have no pg_cron (test/ops-log.test.ts runs the job's command against a
-- stand-in). Apply after the ops_events and invite_log migrations (the job deletes from both) with `supabase db query --remote -f supabase/ops/cleanup.sql`
-- (see "Ops SQL" in docs/setup.md). Re-running replaces the job (cron.schedule upserts by name).

select cron.schedule(
  'reactping-cleanup',
  '30 3 * * *',
  $$
  with cutoff as (
    select now() - interval '30 days' as at
  ), ops as (
    delete from reactping_slack.ops_events where at < (select at from cutoff)
  ), outcomes as (
    delete from reactping_slack.reaction_outcomes where hour < (select at from cutoff)
  ), invitations as (
    delete from reactping_slack.invite_log where at < (select at from cutoff)
  )
  delete from cron.job_run_details where end_time < (select at from cutoff);
  $$
);
