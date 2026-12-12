<img src="logo.png" width="80" height="80" alt="ReactPing logo" />

# ReactPing

A Slack app that DMs you when someone reacts to your messages. Free forever and open source under MIT.

**[Add ReactPing to Slack](https://reactping.com)** · [How it works](https://reactping.com/how-it-works) · [Help](https://reactping.com/help) · [Security](https://reactping.com/security) · [Privacy](https://reactping.com/privacy) · [Changelog](CHANGELOG.md) · [19-second demo](media/launch-video/reactping-launch.mp4)

## What it does

When someone else reacts to a message you wrote, ReactPing's bot DMs you the emoji, who reacted, a link to the message, and a one-line preview when available. New connections request user `reactions:read` and bot `chat:write`, `app_mentions:read`, `commands`, and `users:read`. Existing workspaces can keep reaction notifications without the roster permission until they reconnect.

Type `/reactping` (or mention @ReactPing) for a private menu: send a test notification, share ReactPing, and, for workspace admins, Admin Configuration (`/reactping admin`), where admins see who has connected, who was invited and when the workspace last sent invitations. They can invite the remaining members, enable weekly reminders until connection or opt-out, and automatically invite new members. From ReactPing's Home tab, Admin Configuration and the test result open in a pop-up window instead. [Help](https://reactping.com/help) covers every command. Disconnecting also stops future invitations for that member in that workspace.

Why it exists: Slack lists reactions in its Activity tab, but its [notification settings](https://slack.com/help/articles/360025446073-Guide-to-Slack-notifications) alert you for DMs, mentions, thread replies, and keywords, not reactions. ReactPing fills that gap.

- **Same workspace only.** A reaction notifies only that workspace's connected author. There is no cross-workspace routing.
- **Slack is the account.** You are your Slack workspace ID plus user ID. No email or password.
- **Stores no messages.** The preview is fetched when the DM is sent and never stored or logged. ReactPing stores encrypted tokens, granted permissions, and reconnect reminders sent, announcement delivery and mute status per connected person, workspace invite settings and per-member invitation timestamps and opt-outs, workspace-level connect and disconnect events and cleanup markers (no user IDs or tokens), a total of notifications sent, hourly counts of reaction outcomes per workspace for outage alerts and admin totals, and a 30-day log of invitation attempts.
- **Best effort.** Slack's request is acknowledged immediately and the DM is sent right after. Reaction notifications are never queued, retried, or backfilled, so an occasional notification can be lost.
- **Disconnect anytime** from ReactPing's Home tab in Slack, or remove the app from the workspace.

## Scope

V1 includes admin-managed workspace invitations and member opt-out, plus a welcome DM, the Home tab, a website feedback form, and in-Slack help and sharing through @ReactPing mentions and `/reactping` (approved in [issue #5](https://github.com/ElliotDrel/reactping/issues/5), November 23, 2026), plus rare announcement DMs without a mute button (Elliot, November 30, 2026; supersedes the original button) and reconnect reminders when a new feature needs a permission (Elliot, November 25, 2026). ReactPing is free forever: no paid plan, trial, or ads (Elliot's decision, November 17, 2026; superseded: billing listed as deferred). Deferred: a single inbox across workspaces, digests, per-emoji filters, backfill, and Enterprise Grid installs.

Ship criteria (all met November 17, 2026): the hosted app works end to end in more than one workspace, Disconnect deletes connection data while retaining a per-member invitation opt-out; uninstall deletes workspace connection and invitation data while workspace-only activity and cleanup markers remain, and no message content is collected. Live coverage is in [verification](docs/verification.md).

## How it's built

TypeScript on Node 24: a Next.js App Router app on Vercel. The pages in `src/app/` are prerendered at build time (the homepage refreshes its HTML usage totals every five minutes), and one catch-all API route (`src/app/api/[...path]/route.ts`) passes every request to one handler (`src/handler.ts`), with Supabase Postgres for storage. [Setup](docs/setup.md) covers the architecture, environment, and self-hosting.

## Development

Requires Node 24+ and Docker for the database tests.

```sh
npm ci
npm run db:test:start                 # disposable Postgres on 127.0.0.1:54329
export TEST_DATABASE_URL=postgres://postgres:postgres@127.0.0.1:54329/postgres
npm run check                         # format:check, icons:check, typecheck, lint, unavailable + fixture builds, full test suite
npm run db:test:stop
```

The tests mock Slack, create and drop their own databases, and refuse remote hosts. `npm run check` requires this local database: it builds and tests the site once with an unavailable database and once with known usage totals, then runs the full suite. Its temporary fixture database is always removed. Run `npm test` after `npm run check` to reuse the healthy fixture build; without `TEST_DATABASE_URL` the other Postgres suites are skipped.

## Contributing, security, license

See [CONTRIBUTING.md](CONTRIBUTING.md) and [SECURITY.md](SECURITY.md). Released under the [MIT License](LICENSE).
