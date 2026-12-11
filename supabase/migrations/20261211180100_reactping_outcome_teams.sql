-- Count reaction outcomes per workspace, so Admin Configuration can show how many reactions went to members who
-- haven't connected, and the weekly check-in can see which workspaces are missing the most.
--
-- Adds the workspace ID only: still no user, channel, or message data. Rows from before this migration (at most 30
-- days, see supabase/ops/cleanup.sql) get '' (workspace unknown) and are still summed by /api/health and the alerts
-- job. Apply right before deploying: until the new code is live, the old code's `on conflict (hour, outcome)` upserts
-- fail and those minutes' counts are lost (DMs are unaffected).

alter table reactping_slack.reaction_outcomes
  add column team_id text not null default '' check (team_id = '' or team_id ~ '^T[A-Z0-9]{1,31}$');
alter table reactping_slack.reaction_outcomes drop constraint reaction_outcomes_pkey;
alter table reactping_slack.reaction_outcomes add primary key (hour, team_id, outcome);
