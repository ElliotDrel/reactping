
create table reactping_slack.invite_settings (
 team_id text primary key,
 weekly boolean not null default false,
 new_members boolean not null default false
);
create table reactping_slack.invites (
 team_id text not null,
 user_id text not null,
 opted_out boolean not null default false,
 sent_at timestamptz,
 primary key (team_id, user_id)
);
alter table reactping_slack.invite_settings enable row level security;
alter table reactping_slack.invites enable row level security;
revoke all on reactping_slack.invite_settings, reactping_slack.invites from public, anon, authenticated;
