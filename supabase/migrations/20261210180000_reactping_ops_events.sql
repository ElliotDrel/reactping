-- The ops log, written for agents: every alert posted to the ops channel and every worker run, with full context in
-- `details` (steps, error codes, messages and stacks, counts, related IDs). Slack shows only `summary`.
--
-- May hold error text and workspace, user, announcement and feedback IDs (this table is private); never intentionally
-- tokens, OAuth codes, emails, or Slack message content. Kept 30 days, like every log here (supabase/ops/cleanup.sql).
-- Same lockdown as the other tables: RLS on, no policies, no anon/authenticated privileges.

create table reactping_slack.ops_events (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  source text not null check (source ~ '^[a-z][a-z0-9-]{0,39}$'),
  kind text not null check (kind in ('alert', 'run')),
  summary text not null check (char_length(summary) between 1 and 1000),
  details jsonb not null default '{}' check (jsonb_typeof(details) = 'object'),
  -- An alert: whether it reached Slack (for pg_net jobs, queued to it). A run: whether the run posted an alert.
  alerted boolean not null default false
);
create index ops_events_source_at on reactping_slack.ops_events (source, at);

alter table reactping_slack.ops_events enable row level security;

revoke all on reactping_slack.ops_events from public, anon, authenticated;
revoke all on all sequences in schema reactping_slack from public, anon, authenticated;
