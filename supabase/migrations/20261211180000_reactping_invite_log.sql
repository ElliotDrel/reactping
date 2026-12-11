-- invite_log: one row per invitation DM attempt (src/invites.ts); `invites` stays the current state. Kinds and
-- results are in docs/setup.md (Data). Private: workspace and user IDs, never tokens or message content. Kept 30
-- days (supabase/ops/cleanup.sql) and deleted with the workspace. RLS on, no policies, no anon/authenticated grants.
--
-- invite_settings.last_sent_at: the latest send Slack confirmed ("Last invitations sent"; `invites.sent_at` is
-- claimed before the DM). Backfilled from claims, so it may start at one unconfirmed send; the backfill only moves
-- it forward and is re-run after the deploy. invite_settings.scan_generation: bumped by each new roster scan, so a
-- request still in flight for an older scan can't advance, reset, or cancel it.

create table reactping_slack.invite_log (
  id bigint generated always as identity primary key,
  at timestamptz not null default now(),
  team_id text not null check (team_id ~ '^T[A-Z0-9]{1,31}$'),
  user_id text not null check (user_id ~ '^[UW][A-Z0-9]{1,31}$'),
  kind text not null check (kind in ('manual', 'weekly', 'new_member')),
  result text not null check (result in ('sent', 'failed', 'skipped')),
  error text check (char_length(error) between 1 and 60),
  check ((result = 'failed') = (error is not null))
);

alter table reactping_slack.invite_log enable row level security;

revoke all on reactping_slack.invite_log from public, anon, authenticated;
revoke all on all sequences in schema reactping_slack from public, anon, authenticated;

alter table reactping_slack.invite_settings
  add column last_sent_at timestamptz,
  add column scan_generation bigint not null default 0;
insert into reactping_slack.invite_settings (team_id, last_sent_at)
select team_id, max(sent_at) from reactping_slack.invites where sent_at > '-infinity' group by team_id
on conflict (team_id) do update
set last_sent_at = greatest(invite_settings.last_sent_at, excluded.last_sent_at);
