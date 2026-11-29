-- Order OAuth attempts against workspace-wide cleanup across every app instance.
-- Keep the sequence's default CACHE 1: values are a logical clock, not a pool of per-session IDs.
create sequence reactping_slack.installation_generation;

-- No user IDs, tokens, or message content. Event IDs make cleanup idempotent even after a later reinstall.
create table reactping_slack.workspace_invalidations (
  team_id text not null check (team_id ~ '^T[A-Z0-9]{1,31}$'),
  event_id text not null check (length(event_id) between 1 and 200),
  generation bigint not null check (generation > 0),
  primary key (team_id, event_id)
);
create index workspace_invalidations_generation on reactping_slack.workspace_invalidations (team_id, generation);
alter table reactping_slack.workspace_invalidations enable row level security;
revoke all on reactping_slack.workspace_invalidations from public, anon, authenticated;
revoke all on sequence reactping_slack.installation_generation from public, anon, authenticated;
