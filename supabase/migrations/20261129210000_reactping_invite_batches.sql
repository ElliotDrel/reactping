-- Resume bounded roster scans and enforce the same Slack identity formats as installations.
alter table reactping_slack.invite_settings
  add column scan_cursor text,
  add column scan_pending boolean not null default false,
  add constraint invite_settings_team_id_format check (team_id ~ '^T[A-Z0-9]{1,31}$');
alter table reactping_slack.invites
  add constraint invites_team_id_format check (team_id ~ '^T[A-Z0-9]{1,31}$'),
  add constraint invites_user_id_format check (user_id ~ '^[UW][A-Z0-9]{1,31}$');
