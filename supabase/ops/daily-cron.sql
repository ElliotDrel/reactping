-- Daily at 16:00 UTC (11am or noon ET): call the reactping-daily Edge Function (reconnect reminders, then any due
-- announcement; src/daily.ts). It runs on Supabase, not Vercel, so it never uses Vercel's CPU allowance.
--
-- Not a migration: local test databases have no pg_cron, pg_net, or Vault. Apply once to the hosted project with
-- `supabase db query --remote -f supabase/ops/daily-cron.sql`, after storing the function's URL in Vault:
--   select vault.create_secret('https://<project-ref>.supabase.co/functions/v1/reactping-daily', 'reactping_daily_url');
-- The bearer secret is generated inside the database and never leaves it: pg_cron sends it, the function reads it
-- back from Vault to compare. Re-running keeps the secret and replaces the job (cron.schedule upserts by name).

select vault.create_secret(encode(extensions.gen_random_bytes(32), 'hex'), 'reactping_daily_secret')
where not exists (select 1 from vault.secrets where name = 'reactping_daily_secret');

select cron.schedule(
  'reactping-daily',
  '0 16 * * *',
  $$
  select net.http_post(
    url := (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_url'),
    headers := jsonb_build_object(
      'authorization',
      'Bearer ' || (select decrypted_secret from vault.decrypted_secrets where name = 'reactping_daily_secret')
    ),
    timeout_milliseconds := 120000
  );
  $$
);
