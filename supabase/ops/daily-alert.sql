-- Daily at 14:00 UTC (9 or 10am ET): post to the alerts channel when no reaction events arrived in 24 hours, which
-- means Slack stopped sending them. Failed DMs and new feedback are alerted by the app itself (ALERT_WEBHOOK_URL).
-- Each run writes a `run` row to reactping_slack.ops_events with the 24-hour counts by outcome, and an alert also
-- writes an `alert` row (`alerted` there means queued to pg_net; its response is in net._http_response).
--
-- Not a migration: local test databases have no pg_cron, pg_net, or Vault (test/ops-log.test.ts runs the job's
-- command against stand-ins). Apply after the ops_events migration with
-- `supabase db query --remote -f supabase/ops/daily-alert.sql` (see "Ops SQL" in docs/setup.md), after storing the
-- webhook URL in Vault:
--   select vault.create_secret('<webhook url>', 'reactping_alert_webhook');
-- Re-running replaces the job (cron.schedule upserts by name).

select cron.schedule(
  'reactping-no-events',
  '0 14 * * *',
  $$
  with outcomes as (
    select outcome, sum(count)::int as total
    from reactping_slack.reaction_outcomes
    where hour > now() - interval '24 hours'
    group by outcome
  ), result as (
    select coalesce(sum(total), 0)::int as events, coalesce(jsonb_object_agg(outcome, total), '{}') as by_outcome
    from outcomes
  ), alert as (
    select net.http_post(
      url := (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_alert_webhook'),
      body := jsonb_build_object(
        'text',
        'ReactPing: no reaction events in 24 hours, so Slack may have stopped sending them. '
          || 'Check https://reactping.com/api/health and "When DMs go missing" in docs/setup.md.'
      )
    ) as request_id
    from result
    where events = 0
  ), alert_row as (
    insert into reactping_slack.ops_events (source, kind, summary, details, alerted)
    select 'no-events', 'alert', 'ReactPing: no reaction events in 24 hours',
      jsonb_build_object('events_24h', 0, 'pg_net_request_id', request_id), true
    from alert
  )
  insert into reactping_slack.ops_events (source, kind, summary, details, alerted)
  select 'no-events', 'run',
    case when events = 0 then 'ReactPing no-events check failed: no reaction events in 24 hours'
      else 'ReactPing no-events check succeeded' end,
    jsonb_build_object('ok', events > 0, 'events_24h', events, 'by_outcome', by_outcome),
    exists (select 1 from alert)
  from result;
  $$
);
