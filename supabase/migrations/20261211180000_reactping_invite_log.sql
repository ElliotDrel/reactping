-- Every invitation DM attempt, appended once per attempt (src/invites.ts), so agents can see who was invited, when,
-- why, and whether Slack accepted it. `invites` stays the current state; this is the history.
--
-- Also on invite_settings: `last_sent_at`, the latest send Slack confirmed (Admin Configuration's "Last invitations
-- sent"; `invites.sent_at` is set before the DM, so it can't tell a confirmed send from a claim). It starts from the
-- latest claim so far, which may include an unconfirmed one; the backfill only ever moves it forward, so re-running
-- it after the deploy picks up sends made by the old code in between. And `scan_generation`, bumped by each new roster scan so a request still in flight for an older scan
-- can't advance, reset, or cancel it.
--
-- kind: `manual` (a first invitation from an admin's round, including the part the daily run finishes), `weekly` (a
-- weekly reminder), `new_member` (sent when someone joined the workspace). result: `sent`, `failed` (with Slack's
-- error code; `request_failed` and `http_5xx` are ambiguous and the member may have received it), or `skipped` (the
-- claim was refused: already invited, opted out, or connected meanwhile). Deleted with the workspace on uninstall.
-- Holds workspace and user IDs (this table is private); never tokens or message content. Kept 30 days, like every
-- log here (supabase/ops/cleanup.sql). Same lockdown as the other tables: RLS on, no policies, no anon/authenticated
-- privileges.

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
create index invite_log_team_at on reactping_slack.invite_log (team_id, at);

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
