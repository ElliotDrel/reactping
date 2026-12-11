-- Daily at 16:30 UTC, half an hour after the daily run, post to the alerts channel and record an `alert` row in
-- reactping_slack.ops_events when:
--   * no reaction events arrived in 24 hours, which means Slack stopped sending them;
--   * the 16:00 daily run recorded no `run` row: the worker refused the call (401, 503), crashed, timed out, or lost
--     its database, so it couldn't report the failure itself. (A run that finishes with a failure alerts on its own.)
-- Failed DMs, new feedback and worker step failures are alerted by the app itself. `alerted` here means queued to
-- pg_net.
--
-- Not a migration: local test databases have no pg_cron, pg_net, or Vault (test/ops-log.test.ts runs the job's
-- command against stand-ins). Apply after the ops_events migration with
-- `supabase db query --remote -f supabase/ops/daily-alert.sql` (see "Ops SQL" in docs/setup.md), after storing the
-- webhook URL in Vault:
--   select vault.create_secret('<webhook url>', 'reactping_alert_webhook');
-- Re-running replaces the job (cron.schedule upserts by name). It replaces the former 14:00 `reactping-no-events` job.

select cron.unschedule('reactping-no-events') from cron.job where jobname = 'reactping-no-events';

select cron.schedule(
  'reactping-alerts',
  '30 16 * * *',
  $$
  with due (source, summary, text) as (
    select 'no-events', 'ReactPing: no reaction events in 24 hours',
      'ReactPing: no reaction events in 24 hours, so Slack may have stopped sending them. '
        || 'Check https://reactping.com/api/health and "When DMs go missing" in docs/setup.md.'
    where not exists (
      select 1 from reactping_slack.reaction_outcomes where hour > now() - interval '24 hours'
    )
    union all
    select 'daily', 'ReactPing daily run recorded no result',
      'ReactPing: the 16:00 UTC daily run recorded no result, so the reactping-daily worker refused the call, crashed '
        || 'or timed out. Check its Edge Function logs and "Ops log" in docs/setup.md.'
    where not exists (
      select 1 from reactping_slack.ops_events
      where source = 'daily' and kind = 'run' and at > now() - interval '1 hour'
    )
  ), sent as (
    select source, summary, net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_alert_webhook'),
      body := jsonb_build_object('text', text)
    ) as request_id
    from due
  )
  insert into reactping_slack.ops_events (source, kind, summary, details, alerted)
  select source, 'alert', summary, jsonb_build_object('pg_net_request_id', request_id), true from sent;
  $$
);
