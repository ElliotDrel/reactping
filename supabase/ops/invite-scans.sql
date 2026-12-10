-- Every minute: resume pending roster scans within Slack's cursor lifetime. No HTTP request is made when no scan is
-- pending. Uses the daily worker's existing Vault URL and bearer secret, with its invitations-only mode. Scans that did
-- work or failed are recorded in reactping_slack.ops_events, and a failed scan alerts once per failure streak
-- (src/daily.ts).
--
-- Not a migration: local test databases have no pg_cron, pg_net, or Vault. Apply after daily-cron.sql with
-- `supabase db query --remote -f supabase/ops/invite-scans.sql` (see "Ops SQL" in docs/setup.md). Re-running replaces
-- the job (cron.schedule upserts by name).

select cron.schedule(
  'reactping-invite-scans',
  '* * * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_url') || '?invitations=1',
    headers := jsonb_build_object(
      'authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_secret')
    ),
    timeout_milliseconds := 120000
  )
  where exists (select 1 from reactping_slack.invite_settings where scan_pending);
  $$
);
