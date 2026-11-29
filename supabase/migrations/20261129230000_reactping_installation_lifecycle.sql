-- Order OAuth attempts against workspace-wide cleanup across every app instance.
-- Keep the sequence's default CACHE 1: values are a logical clock, not a pool of per-session IDs.
create sequence reactping_slack.installation_generation;

-- No user IDs, tokens, or message content. Event IDs make cleanup idempotent even after a later reinstall.
create table reactping_slack.workspace_invalidations (
  team_id text not null check (team_id ~ '^T[A-Z0-9]{1,31}$'),
  event_id text not null check (length(event_id) between 1 and 200),
  generation bigint not null check (generation > 0),
  event_time bigint not null check (event_time > 0 and event_time < 253402300799),
  primary key (team_id, event_id)
);
create index workspace_invalidations_generation on reactping_slack.workspace_invalidations (team_id, generation);
alter table reactping_slack.workspace_invalidations enable row level security;
revoke all on reactping_slack.workspace_invalidations from public, anon, authenticated;
revoke all on sequence reactping_slack.installation_generation from public, anon, authenticated;

-- Existing rows have no provable OAuth start time and remain eligible for cleanup.
alter table reactping_slack.installations
  add column oauth_started_at timestamptz not null default '-infinity',
  add column oauth_generation bigint not null default 0 check (oauth_generation >= 0);
