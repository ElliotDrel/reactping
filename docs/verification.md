# Verification

Automated tests mock Slack. Each section identifies the environment where behavior was observed. The production coverage below refers to the hosted app at [reactping.com](https://reactping.com). Isolated-fixture results establish coverage only for their named environment. Change a row to Verified only after seeing the behavior yourself, and add a dated log entry.

## Live coverage

| Check                                                                       | Status     | Evidence                        |
| --------------------------------------------------------------------------- | ---------- | ------------------------------- |
| Slack verifies the event and interactivity URLs                             | Verified   | Nov 14                          |
| Add to Slack completes; welcome DM arrives; Home shows Connected            | Verified   | Nov 14                          |
| Another person's reaction in a public channel sends one DM with a link      | Verified   | Nov 14; Nov 17 (four reactors)  |
| DM includes the message preview                                             | Verified   | Nov 16 (owner report)           |
| Self-reaction notifies only in workspaces listed in `SELF_REACTION_TEAMS`   | Verified   | Nov 19 (on, Next.js production) |
| Second workspace: install and reaction DM                                   | Verified   | Nov 15 (owner report)           |
| Disconnect: row deleted, user token revoked, Home shows Not connected       | Verified   | Nov 17                          |
| Remove the app: all the workspace's rows deleted, `uninstalled` logged      | Verified   | Nov 17                          |
| Reinstall after removal works                                               | Verified   | Nov 17                          |
| Feedback form saves, with Slack source attribution                          | Verified   | Nov 17                          |
| Private channel, thread reply, 1:1 DM, group DM, Slack Connect              | Unverified |                                 |
| Own reaction (default mode), file reaction, `reaction_removed` send nothing | Unverified |                                 |
| Revoking the user grant in Slack deletes the row (`tokens_revoked`)         | Unverified |                                 |
| Callback replay or browser switch shows "This connection link expired"      | Unverified |                                 |
| Function logs contain no tokens, codes, or message content                  | Unverified |                                 |

## Mobile acceptance checks (pending)

Run these on iOS (Safari) and Android (Chrome), using a signed-in Slack workspace:

- Open `/connect` in the browser, approve the requested scopes, and confirm the connected page and welcome DM.
- Tap Open Slack app and verify the correct workspace and ReactPing Messages tab open. Verify the HTTPS fallback separately, including when the app is absent.
- Connect on desktop and confirm the same account receives reaction DMs on mobile without another connection.
- Enable immediate mobile notifications in Slack, allow OS notifications, and test a real reaction with desktop Slack active. Confirm the push opens the DM and its message link opens the original message.
- Disconnect via the Home tab and verify further reactions do not notify. Confirm cancelling or changing browsers during OAuth still fails safely.

See [Slack deep linking](https://docs.slack.dev/interactivity/deep-linking/) and [notification preferences](https://slack.com/help/articles/201355156-Configure-your-Slack-notifications).

## Mentions and `/reactping` acceptance checks (partly verified, issue #5)

Desktop results are in the November 24 log entry. Still pending: mobile, a second (teammate) account, share from a new welcome DM, person-to-person DMs, admin approval, and reauthorizing another workspace.

Use two accounts (recommender and teammate) on desktop, iOS, and Android. Automated tests cover copy, button order, visibility, signatures, and workspace checks; these need live Slack:

- Bare `@ReactPing` from a connected and an unconnected account: private menu inline for a top-level mention, inside the thread for a threaded one.
- Send test notification: test DM arrives, Open DM opens the right workspace's ReactPing DM. Push on mobile only if observed.
- Share ReactPing from a threaded menu: card posts in that thread (relies on `thread_ts` in the button's container), then the private confirmation.
- `@ReactPing install`, `/reactping install` in a channel and in a person-to-person DM (where Slack may refuse a public post: expect the copyable link).
- Share from the welcome DM: the picker opens; picking a channel, a person, and a group DM each posts the card there with a private confirmation.
- Teammate taps Connect ReactPing on the card: Slack preselects the workspace, the teammate's own account connects, welcome DM has three buttons. Reconnect shows "You're already connected!" and a short Reconnected DM, no second welcome.
- A workspace requiring admin approval: record what Slack shows and whether the callback ever returns `app_not_admin_approved` or `admin_approval_required` (unverified error codes).
- After deploy, reauthorize an existing workspace for the new scopes; reaction DMs, Home tab, and Disconnect still work.

Not tested by design: Slack retries (ignored) and outage recovery (no backfill).

## Log

**November 24, 2026: mentions and `/reactping` live on desktop.** After #6 deployed and the Slack app gained `app_mentions:read`, `commands`, the `app_mention` event, and `/reactping`, one connected account tested in a private channel:

- `/reactping` and Send test notification worked: the private menu appeared, the test DM arrived, and "Test notification sent!" showed with Open DM.
- `/reactping settings` showed the help menu.
- Reconnecting showed "You're already connected!" with no second welcome DM.

Two bugs were found and fixed the same day:

- **Invisible mention reply (#8).** A top-level mention's private menu went into a new thread, which Slack doesn't show without replies. Menus now appear inline at top level and in the thread for threaded mentions.
- **Threaded share fails (#9).** Every `response_url` post from a threaded menu failed with `wrong_thread_ts`. Threads now use the bot token.

After both fixes:

- A top-level mention showed the inline menu. Share posted the public card plus "Shared successfully!".
- A mention inside a thread showed its menu there. Share posted the card in the thread, Send test notification delivered, and no `engagement_failed` logs appeared.
- `@ReactPing install` posted the public card in the channel.

**November 19, 2026: Next.js migration and per-workspace self-testing.** After `v1.2.0` (Next.js) deployed, every page, `/api/health`, `/api/stats`, the old-host redirect, and Add to Slack (302 to Slack with the `__Host-` cookie) checked out; an unsigned event POST returned 401. With `SELF_REACTION_TEAMS` set to the development workspace and a redeploy, a self-reaction in `#home` produced a DM with the message preview, `reaction_outcomes` logged `sent`, and the Home tab showed "Testing mode is on". This also confirms Slack events reach the Next.js API in production.

**November 19, 2026: Slack alerts and poll totals.** A separate "ReactPing Alerts" app posts to a private `#reactping-alerts` channel in the development workspace. Verified live: a website feedback entry posted there (no `alert_failed`), and a `net.http_post` from Supabase using the Vault secret returned 200. The `reactping-no-events` pg_cron job runs daily at 14:00 UTC. After the deploy, a real reaction logged `outcome: sent`, and `/api/health` reported 2 sent, 1 not connected, and 1 self.

**November 19, 2026: overnight gap, then outcome logging.** A user reported reaction DMs that never came between about 1:30am and 9:30am ET, and confirmed a missed reaction in that window. Vercel request logs (12-hour retention) show only one reaction event from Slack between 1:38am and 9:37am (at 4:01am), all answered 200, with no Slack retries; the database had no errors and Slack posted no incident. Conclusion: Slack did not send those events; the cause on Slack's side is unknown. DMs on reactping.com were confirmed working (the notification total rose from 13 to 26 after the move). Added `reaction_outcomes`, `/api/health`, and an hourly `health` workflow (superseded the same day by Slack alerts and a Supabase daily check) so the next gap shows whether Slack sent events and why any DM failed.

**November 17, 2026: moved to reactping.com.** Slack verified `https://reactping.com/api/slack/events` (signed challenge) and saved the new events and interactivity URLs; the reactping.com OAuth redirect URL was added beside the old one. Live: `reactping.vercel.app` pages and `www.reactping.com` 308 to `reactping.com`, `/api/` on the old host still answers (unsigned events 401, install redirects to the new host), and `/api/slack/install` sends Slack `redirect_uri=https://reactping.com/api/slack/oauth/callback`. A real reaction on the new host is not yet observed; the multi-person test covers it.

**November 17, 2026: demo recording, reinstall, and multiple reactors.** After the app was removed and reinstalled in Elliot's workspace, four other people reacted to one public-channel message; each reaction produced its own DM. After `INCLUDE_SELF_REACTIONS` was turned off and redeployed, the Home tab no longer showed the testing notice.

**November 17, 2026: Disconnect and uninstall.** Disconnect on the Home tab in a second workspace logged `installation_disconnected` then `tokens_revoked`, and the row was gone. Elliot then removed ReactPing from both workspaces; the remaining row was deleted and `activity` recorded `uninstalled`.

**November 17, 2026: feedback form.** Two website entries (with and without name and email) saved as `website`; one sent from the Home tab's link saved as `slack_home`, so the UTM tags reached the handler through the Referer. Setting `status` stamped `status_at`. The live app requests bot `chat:write` only.

**November 16, 2026: message preview.** Elliot reports a reaction DM showing "your message" as the link and a quoted preview. `reactions.get` returns the text with the existing `reactions:read` token; no new scope.

**November 15, 2026: second workspace.** Unlisted distribution enabled. Elliot installed ReactPing in a second workspace and received a reaction DM there (owner report).

**November 14, 2026: first live Slack tests.** Slack verified the URLs; OAuth, the welcome DM, and Home worked. With `INCLUDE_SELF_REACTIONS=true`, Elliot's own reaction produced a DM whose link opened the message. In normal mode, Tester B's two reactions each produced a correct DM.

**November 13, 2026: Slack-only version deployed.** Hosted checks without Slack calls passed: pages and security headers, 404s for removed routes, install redirect with a Secure HttpOnly cookie, callback without a cookie 400, unsigned or badly signed Slack requests 401. The previous account-backed backend (Supabase Auth, delivery cron, Vault secrets, unused Vercel variables) was then removed.

Earlier builds (an October SQLite service and a November account-backed version) are in git history.

## Workspace invitations - November 29, 2026

Verified in a separate Slack verification app, against the production Next.js build of the feature branch, a disposable local PostgreSQL database, and a temporary HTTPS callback tunnel. This test app used a separate database. Later production migration and Slack configuration changes are recorded below. The account owner authorized testing with their own account and documenting remaining multi-user checks.

| Check                                                                            | Result                                                                                       |
| -------------------------------------------------------------------------------- | -------------------------------------------------------------------------------------------- |
| Slack verifies the signed event callback URL                                     | Verified in isolated fixture                                                                 |
| OAuth grants the roster scope and connects the account                           | Verified in isolated fixture                                                                 |
| Workspace owner receives admin welcome controls                                  | Verified in isolated fixture                                                                 |
| Manage invites and invite confirmation buttons deliver live callbacks            | Verified in isolated fixture                                                                 |
| Invitation DM includes Connect and Don't remind me                               | Verified in isolated fixture                                                                 |
| Weekly reminder arrives after eligibility                                        | Verified in isolated fixture through former `GET /api/cron/daily`, timestamp aged eight days |
| Opt-out persists and suppresses an overdue reminder                              | Verified in isolated fixture through the former `GET /api/cron/daily` route                  |
| Opted-out recipient remains in the admin's unconnected list                      | Verified in isolated fixture                                                                 |
| Weekly and new-member settings persist                                           | Verified in isolated fixture                                                                 |
| Connected recipient leaves the unconnected list and receives no overdue reminder | Verified in isolated fixture                                                                 |
| Disconnect deletes the connection and stops invitation reminders                 | Verified in isolated fixture                                                                 |
| Independent non-admin session is denied admin controls                           | Automated coverage only; live check pending                                                  |
| A genuine new-member join triggers the welcome invitation                        | Live check pending                                                                           |
| Separate recipient completes OAuth from an invitation                            | Live check pending                                                                           |

The workspace had one active human member. To exercise an unconnected recipient, a temporary token-holder installation retained the verification bot token while the owner's connection was removed in the disposable database. All invitation delivery, button callbacks, OAuth, opt-out and disconnect interactions used real Slack APIs and the normal HTTP handler. The fixture does not establish coverage for a never-connected second member or an actual join event. Reminder timing was tested by aging disposable timestamps, without waiting a calendar week.

The production invitation migration was applied through the authenticated Supabase CLI on November 29, 2026. Release preparation also integrated the worker with the Supabase Edge Function introduced by the current main branch. The former Vercel HTTP cron route is superseded. The live reminder delivery and suppression runs above used that local HTTP route before the worker moved. The updated shipping entry point was subsequently rechecked against live Slack, as recorded below. Multi-user and genuine join checks remain pending as listed above.

The updated Supabase Edge Function entry point also passed Deno typechecking and a local Deno runtime smoke test against the disposable database: unauthenticated requests returned 401 and authenticated requests returned 200 with reconnect, announcement and invitation results. This smoke test had no connected recipients and does not replace the real Slack delivery checks above.

Production Slack configuration was prepared using the individual permission and event controls: bot `users:read` and bot event `team_join` were added. The existing callback URL remains `https://reactping.com/api/slack/events`. Existing workspaces must reconnect before invitation controls can use the new permission. The feature application code and Edge Function deploy after merge.

### Reviewed worker recheck - November 29, 2026

After the pagination and claim-recovery review fixes, the actual `supabase/functions/reactping-daily/index.ts` entry point ran locally under Deno with the isolated database and the verification app's bot grant. Authenticated calls to `http://localhost:8000/` delivered one invitation and one weekly reminder to the same authorized account. The disposable reminder timestamp was aged eight days. Each response reported `invites.sent = 1` and `invites.failed = 0`. After setting that account's opt-out in the disposable fixture, another authenticated call reported `invites.sent = 0`. Delivery was observed in the verification app's Slack DM. This establishes live Slack delivery through the final worker source in a local Deno fixture, while deployment into the hosted Supabase runtime still occurs after merge. The independent second-user session and real join event remain pending.

The cursor/identity follow-up migration and `supabase/ops/invite-scans.sql` were applied and verified through the production CLI on November 29, 2026. No production scans were pending. The scan-only Deno endpoint was also smoke-tested locally: `http://localhost:8000/?invitations=1` returned 200 with invitation counters only.

### Review follow-up - November 29, 2026

After merging the current main branch, `npm run check` passed both site builds and all 179 tests. Deno typechecking passed for the Edge Function. Added automated checks cover a missing-scope send releasing its claim and stopping after one recipient, permission loss cancelling the short-interval roster scan, signed member-list cursor forwarding, and source-link bounds. No additional live Slack coverage is claimed for these failure paths. After permission loss, an admin reconnects and confirms invitations again to restart discovery; queued recipients are retained.

### Admin welcome clarity - November 29, 2026

The verification app delivered the updated welcome through the real Slack API using the current welcome and invitation builders: one DM includes the admin configuration, four explained actions, current settings, a bold privacy/disconnect note, and privacy-policy/GitHub links. The best-effort sentence is removed from the welcome. The live panel was inspected in Chrome at 1920 x 911; review evidence is cropped to the admin panel to exclude account details. Both site builds and all 181 tests pass, including single-message admin onboarding, ordinary onboarding when admin lookup fails, and toggle-state explanations. Deno typechecking passes.

### In-place admin navigation - November 29, 2026

Live button callbacks in the verification app updated the same 6:26 PM message: weekly reminders changed off and back on, the member list replaced the panel, and Back to settings restored its controls. No new DM was added for those actions. The existing test conversation history was preserved. Both site builds and all 184 tests pass, including signed multi-page interactions producing zero new postMessage calls, opt-out handling and rejection of untrusted response URLs. Deno typechecking passes. The cropped screenshot shows the saved setting and current controls on the existing message.

Design references: [Slack message replacement](https://docs.slack.dev/interactivity/handling-user-interaction/), [Slack App Home settings guidance](https://docs.slack.dev/surfaces/app-home/), [Simple Poll Home/form flow](https://simplepoll.rocks/guides/how-to-create-a-poll-in-slack/) and [Polly settings flow](https://www.polly.ai/help/slack/advanced-options). This change uses a paged interactive message; it does not move settings into App Home.

### Concise admin controls - November 30, 2026

The current verification panel was updated in place with one sentence per item and emojis inside the buttons. Live weekly-reminder callbacks changed the button from green/on to white/off and back to green/on without adding a message; the pre-test setting was restored. The captured panel shows both green/on and white/off controls. Both site builds, all 184 tests, and Deno typechecking pass. The current test connection and other settings were preserved.

**November 29, 2026: OAuth/uninstall concurrency (#29).** Deterministic tests against disposable PostgreSQL pause callbacks during code exchange and immediately before the write, deliver signed synthetic uninstall and bot-revocation events through another handler instance, then resume the callback. They verify HTTP 409, no restored connection or inflated totals, no success side effects, workspace isolation, genuine reinstall, duplicate cleanup, and no revocation of a reused newer token. Store-level tests race independent instances repeatedly and check multiple generations of duplicate events and database permissions. Slack is mocked; no live Slack uninstall or production migration is claimed by these checks. A live removal/reinstall smoke test needs an isolated workspace because uninstall removes every connection in that workspace.

**Review hardening for #29 (automated isolated fixtures).** Additional deterministic tests against disposable PostgreSQL with Slack mocked cover user-only revocation while a callback is paused, distinct delayed uninstall/bot/user-revocation events before and after a later reinstall persists, and rejected enterprise/identity/scope/auth.test callbacks while a newer callback with the same token has not written its row. Rejected callbacks never call auth.revoke. Invalid/missing event timestamps fail before deletion. Same-second cleanup is conservative; timestamps cannot prove sub-second Slack chronology. Additional tests cover slower callbacks finishing after a newer install (including equal database timestamps) and compatibility with the released plain-delete cleanup statement. No live Slack or production migration was tested.

### Main lifecycle integration - November 30, 2026

Merged the current main branch OAuth lifecycle protections into the invitation feature. Invitation cleanup now participates in the lifecycle transaction, opts out only users actually removed, and preserves settings/recipient rows when a conclusively newer installation survives an old event. Both site builds and all 206 tests pass, including targeted integration regressions; Deno typechecking passes. The main lifecycle migration was applied only to the isolated local verification database for this preview refresh. The emoji-button screenshot still matches the unchanged invitation-card builder.

### Private invite command replies - December 3, 2026

Superseded by the in-Slack menu (December 11, 2026): `/reactping invites` now opens the share page and admin controls are a private menu page, so the dual DM-plus-channel delivery below no longer exists.

Automated signed-request checks (isolated database, Slack mocked; not live Slack) verify that `/reactping invites` delivers the same authorized controls to the requester's DM and an ephemeral response at the command's origin. They cover admin/non-admin responses, missing roster permission, independent delivery failures, and message replacement without changing visibility. Both site builds and all 209 tests pass, along with typecheck, lint and formatting.

A local harness using the isolated verification database and verification app's real Slack grant exercised the command's private-channel fallback by deliberately rejecting the response-URL adapter. Slack accepted the DM and ephemeral channel message; Chrome inspection confirmed both rendered and the channel copy showed "Only visible to you". The verification app was added to the development channel for this fallback check. No invitation settings or production grants were changed. This establishes live rendering and fallback delivery, not a new end-to-end Slack slash-command or button callback test; those inbound paths remain covered by signed synthetic requests with Slack mocked.

### Invite review screen - December 3, 2026

Superseded by Admin Configuration (December 11, 2026), which keeps this review inside the settings page.

Invite members and View unconnected members are now one review screen. Automated checks against disposable PostgreSQL, with Slack mocked, cover the following:

- Members are grouped into _Not invited yet_ and _Invited, not connected yet_, and the screen shows the last invitation time.
- The Invite button sends first invitations only, even when a weekly reminder is due.
- The button disappears once everyone has been invited, and an everyone-connected state replaces it when nobody is left.
- Weekly reminders can be turned on from the review screen.
- An opted-out member who was never invited moves to _Invited_ in the same round as real recipients and gets no DM, so the admin view still never depends on opt-outs.

Both site builds, all 212 tests, typecheck, lint and formatting pass.

A local harness rendered four states to the verification app owner's DM through the real Slack API, using the current builders and the isolated verification database read-only: the real roster's everyone-connected state, the settings card, a mixed review page and an all-invited page. The last three used in-memory roster and invitation fixtures. Slack accepted every message. Chrome inspection confirmed the `{date_short_pretty} ({ago})` date token, the green primary Invite button and the grouped mentions. No invitations were sent and no settings changed. Button callbacks were not exercised live; they are covered by signed synthetic requests with Slack mocked.

### In-Slack menu and Admin Configuration - December 11, 2026

Block Kit Builder (Slack's own renderer, in a signed-in browser, no app or workspace data involved) showed that blocks inside a colored attachment collapse behind "Show more" after about five rows and that a header block there renders as small bold text, so the planned brand-color bar was dropped for plain top-level blocks.

Automated checks only: signed synthetic commands, events, and button payloads against disposable PostgreSQL, with Slack mocked. No live Slack behavior is claimed here. They cover the main menu with Admin Configuration only for admins, `admin` falling back to the menu for non-admins, `share`/`invite`/`invites` opening one share page, `install` opening the connect page, the help line for unknown words, in-place replacement from ephemeral pages with a fallback to a new private message, new private pages from the welcome DM, the Home tab opening the admin modal, the read-only reconnect page where `users:read` is missing, page styling (header, dividers, footer), member grouping that never depends on opt-outs (including a rate-limited round), first-invitations-only rounds restarted from roster page 1, the member-list failure fallback after a send, and scan cancellation only when the bot token is unchanged.

Pending live checks in Slack (desktop first, then mobile), each needing a real command or click:

- `/reactping` in a channel and a DM: the page renders with the header, dividers, and footer, on desktop and mobile.
- Each button replaces the same ephemeral message (Share, Main menu, Admin Configuration, Test), including a menu opened by @ReactPing inside a thread.
- Welcome DM Admin Configuration opens a new private page and the welcome stays; Home tab Admin Configuration opens a modal and its toggles update that modal.
- Admin Configuration in a workspace without `users:read`: read-only status and Reconnect; after approving, `/reactping admin` shows the controls.
- Invite from Admin Configuration in a test workspace: invitations arrive, the page moves members to Invited, and "Last invitations sent" shows.
- An older admin message's Send invitations (`rp_invite_confirm`) only opens the page.
- On the next authorized channel share, confirm that the card shows the sharer's name in plain text and that no new mention appears in the sharer's Slack Activity.
- A @ReactPing mention in a public channel answers only the person who mentioned it, and a Home tab test failure arrives as a DM.

### Share attribution

On December 11, 2026, before the fix, a live Slack desktop channel share posted one install card, confirmed privately and preselected the right workspace. The byline created a Slack Activity mention for the sharer. Automated tests cover the plain-text replacement for both the channel button and destination picker, with no live post after the change.
