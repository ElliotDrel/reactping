# Marketplace submission notes

Working answers for future submissions. Recheck against the app and its [privacy policy](https://reactping.com/privacy) before reuse. The separate installation and uninstall walkthrough is for reviewers only.

## Scope explanations

- `app_mentions:read` — When someone mentions @ReactPing in a channel the bot belongs to, ReactPing opens a private menu for that person.
- `chat:write` — ReactPing sends reaction notifications and test DMs, welcomes connected users, sends invitations and reminders, and posts a connection card when a user shares it.
- `commands` — The /reactping command opens a private menu for testing notifications, sharing the app, connecting an account and managing workspace invitations.
- `users:read` — ReactPing checks admin and owner roles before allowing invitation changes. It lists active members so admins can invite teammates who haven't connected. It skips anyone who chose "Don't remind me."
- `reactions:read` — ReactPing receives reaction events on the connected user's messages and reads the associated message to include a short preview and reaction count in the DM. It does not store message text.

## Data handling

Connection records last until disconnect or uninstall. Invitation records last until a member leaves or the app is removed, with opt-outs retained to prevent repeat invitations. Operations logs, hourly reaction totals and invitation logs expire after 30 days. Feedback is retained until deletion is requested. Workspace-only connection events and cleanup markers have no expiry.

Disconnect in the Home tab to delete your connection and request token revocation. An opt-out remains to prevent invitations. When Slack reports an uninstall, ReactPing deletes workspace connections and invitation records. ReactPing does not archive Slack messages.

Supabase stores connection and invitation records, workspace settings, feedback and operational data. Slack tokens are encrypted with AES-256-GCM before storage. Slack message text is read to generate previews and is not stored by ReactPing.

Select Disconnect in the ReactPing Home tab to remove your connection. For other deletion requests, including feedback, email friends@reactping.com or use the feedback form and include your email. We reply within two business days.

## Testing instructions

Use a standard Slack test workspace with two members. Connect as the message author at [ReactPing](https://reactping.com). Choose the workspace and approve access. Check the welcome DM. The other member can stay disconnected.

Post a question in a shared channel. Have the other member react to it. Open the ReactPing DM and follow the message link. By default, the author's own reactions don't trigger a DM. The developer workspace in the walkthrough has self-reactions enabled for testing. Run `/reactping test` to check delivery without a second member. A test DM does not check reaction delivery.

Use the Home tab to disconnect. Remove the app through Slack's app management page when testing is complete. Do not send workspace-wide invitations in a live workspace.
