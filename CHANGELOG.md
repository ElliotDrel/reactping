# Changelog

All notable changes to ReactPing are documented in this file.

The format is based on [Keep a Changelog](https://keepachangelog.com/en/1.1.0/),
and this project adheres to [Semantic Versioning](https://semver.org/spec/v2.0.0.html).

## [Unreleased]

## [1.23.0] - 2026-12-24

### Changed

- **Connecting to Slack.** The connect page now previews Slack's approval screen so you can see where to select Allow. Setup tips moved to the help page.

## [1.22.0] - 2026-12-14

### Changed

- **Website analytics.** Visits record the `?ref=` tag other sites add to links, such as Product Hunt's `?ref=producthunt`, alongside UTM tags and `?r=` short links.

## [1.21.0] - 2026-12-12

### Changed

- **Website.** See how a thumbs-up answers a question, follow an RSVP count in a sample DM, and find setup and troubleshooting steps by task. The site now explains all five permissions, what happens to your data when you disconnect, and how to recover from setup and feedback errors.

## [1.20.0] - 2026-12-12

### Changed

- ReactPing now uses the blue speech bubble and yellow dot in the README, website header, browser tabs and home screen shortcuts.

## [1.19.1] - 2026-12-12

### Fixed

- Shared install cards now show your name in plain text instead of a Slack mention.

## [1.19.0] - 2026-12-12

### Added

- [Terms of service](https://reactping.com/terms) are available before connecting and in the site footer.

### Changed

- The launch video shows how to follow event RSVPs in Slack and uses example names for privacy.

## [1.18.0] - 2026-12-11

### Added

- **Help page screenshots.** [Help](https://reactping.com/help) now shows the menu, the Share page, and Admin Configuration as they look in Slack.

## [1.17.0] - 2026-12-11

### Changed

- **Home tab pages open in a pop-up window.** Admin Configuration and Send test notification on the Home tab now open their page in a Slack pop-up window instead of a DM, and the menu buttons there update the same window. The test notification itself still arrives as a DM, Share ReactPing still opens the destination picker, and Give feedback still opens the website.
- **Weekly reminder status.** While weekly reminders are on, Admin Configuration shows one line under the setting: "ReactPing reminds invited members once a week until they connect." Before anyone is invited, the line says reminders go only to invited members. When members haven't connected but all have been invited, it says "Everyone has been invited." where the Invite button was.
- **Menu footer.** Each menu page ends with `/reactping`, Help, and Changelog, without the command list.

### Removed

- **Invite everyone on the Share page.** Admins invite members from Admin Configuration.

## [1.16.0] - 2026-12-11

### Changed

- **Missed reactions for admins.** Admin Configuration shows "Last 7 days: N reactions went to members who haven't connected." when that happened, so admins can see what their team is missing.
- **Privacy policy.** Lists the 30-day log of invitation attempts, deleted when a workspace removes ReactPing, and says reaction totals now carry the workspace ID so admins can see missed reactions.

### Fixed

- **Last invitations sent** counts only invitations Slack confirmed sending.
- **Invitations.** A weekly reminder Slack refused is retried as a reminder, not as a first invitation. Selecting Invite while the daily run is reading the member list no longer risks skipping members.

## [1.15.0] - 2026-12-11

### Added

- **Help page.** reactping.com/help explains the ReactPing menu and each command (test, share, admin, install), with a short FAQ. It's linked from the site's header and footer and from every menu page in Slack.

### Changed

- **One menu in Slack.** `/reactping` and @ReactPing open a private menu with Send test notification, Share ReactPing, Give feedback, and Admin Configuration for workspace admins. `/reactping admin`, `share`, `test`, and `install` open its pages directly; `invite` and `invites` open the share page. Buttons update the same message, every page has a Main menu button, and an unknown command shows the menu.
- **Admin Configuration.** Workspace admins see both invitation settings and their members as Connected, Not invited yet, and Invited, with when invitations last went out, on one page. Invite sends first invitations only and appears only when someone hasn't been invited; reminders come only from the weekly setting. Admins still can't tell who stopped reminders. Where ReactPing can't see the workspace's members, the page shows the current settings and a Reconnect ReactPing button.
- **Private by default.** Every menu page, reply, and error is visible only to the person who asked, including replies to @ReactPing in public channels; from the Home tab they arrive as a DM. The install card is the only thing ReactPing posts for others to see.
- **Share page.** Post in #channel posts the install card in the current channel, with a "Shared by" line naming you. You can also send it to a person or channel you pick, or copy the install link.
- **`/reactping install`** now shows the Connect button privately instead of posting the install card; Share ReactPing posts the card.
- **Home tab.** Now a short guide: the menu's buttons, how to open the menu, where admin settings are, and links to Help, the changelog, feedback, and adding ReactPing to another workspace.
- **Welcome DM for admins.** Leads with "Get your whole team on ReactPing" and an Admin Configuration button. The share page also offers admins Invite everyone.
- **Slack app description.** Now reads "Get a DM when someone reacts to your messages.", matching the Slack Marketplace listing.
- **Install card.** Adds "Each teammate connects once, about 10 seconds."
- **Reconnecting** sends a short Reconnected DM instead of nothing, and the connected page on reactping.com always offers Add to another workspace, which lets Slack ask which workspace.

### Fixed

- **Invitation status.** "Last invitations sent" counts only invitations that were sent, and a member never moves between Not invited yet and Invited because they opted out.

## [1.14.0] - 2026-12-11

### Changed

- **Support email.** The website now lists friends@reactping.com for support instead of a personal address, and the feedback page says replies come within 2 business days.
- **Privacy policy.** A new section says how long each kind of data is kept, and you can now ask for your data to be transferred as well as seen, exported, or deleted.

## [1.13.1] - 2026-12-11

### Fixed

- **Scheduled announcements.** A scheduled announcement now reaches everyone connected by its send time, not only people connected when it was written, and goes out even if it was written before an announcement scheduled sooner.

## [1.13.0] - 2026-12-11

### Changed

- **Feedback spam protection.** The feedback form now catches automated submissions with a hidden field and a minimum time on the page. They are kept for review instead of alerting the developer; real feedback still alerts as before. Without JavaScript, feedback is still saved but waits for that review.
- **Privacy policy.** Says feedback that looks automated is kept for review instead of being posted to the developer's Slack channel.

### Removed

- **Feedback analytics event.** The website no longer sends a feedback-submission event to PostHog, and the privacy page, security page, and AI documentation no longer list it.

## [1.12.0] - 2026-12-10

### Changed

- **Privacy policy.** Describes ReactPing's operations log: kept for 30 days in the private database, it may contain error text and Slack IDs and never intentionally stores tokens, email addresses, or Slack message content.

## [1.11.0] - 2026-12-10

### Changed

- **Website analytics.** The website now measures clicks, plus mouse movement and scrolling for heatmaps, alongside visits and JavaScript errors. It still never records screens or sessions, and ReactPing still never tracks what you do in Slack; the privacy page, security page, and AI documentation say so.

## [1.10.1] - 2026-12-10

### Security

- **Dependency fixes.** Updated dependencies to close a critical command-injection flaw in `cross-spawn` and a high-severity HTML sanitizer bypass in `dompurify`, which the website analytics library bundles.

## [1.10.0] - 2026-11-30

### Added

- **Admin navigation.** Invitation buttons update the same settings message, with confirmation and member-list pages that return to settings.
- **Welcome message.** Admin invitation controls appear in the welcome DM, with one-sentence explanations and state-aware emoji buttons, clearer privacy information and links to the privacy policy and source code.
- **Workspace invitations.** Workspace admins can invite members, enable weekly connection reminders with member opt-out, invite new members automatically, and view members who have not connected. Existing workspaces reconnect to approve the `users:read` permission.

### Removed

- **Announcement mute button.** New announcement DMs omit the mute button; existing mute preferences remain honored.

## [1.9.1] - 2026-11-30

### Fixed

- **Uninstall during OAuth.** Workspace cleanup now atomically invalidates pending connections across server instances, preventing removed users from reappearing in usage totals. Later reinstalls remain possible; duplicate cleanup events and conclusively older delayed events preserve them. User-only revocation also invalidates pending callbacks, and rejected callbacks discard credentials without risking revocation of a reused newer token.

## [1.9.0] - 2026-11-29

### Added

- **Connected-user count.** The homepage shows current users counted per workspace, alongside workspaces and delivered reaction DMs, in crawlable HTML refreshed every five minutes.

### Fixed

- **Privacy wording.** Website copy, search descriptions, structured data, and AI documentation distinguish Slack activity privacy from website analytics.
- **Analytics overhead.** Disabled unused PostHog surveys and automatic interaction, dead-click, and heatmap capture while retaining visit attribution, explicit events, errors, and web vitals.

## [1.8.0] - 2026-11-27

### Added

- **Website icons.** Browser tabs adapt to light and dark themes, and saved mobile shortcuts use properly sized Apple and Android icons, including maskable and monochrome variants.

### Fixed

- **Favicon discovery.** The conventional favicon URL now works. All pages, including connection results, share the same icon links.

## [1.7.0] - 2026-11-25

### Added

- **Announcements.** Occasional DMs about updates (or a holiday note), sent once to each person connected before it was written, with a **Mute announcements** button. Muting lasts until you disconnect; reaction DMs are unaffected.

## [1.6.0] - 2026-11-25

### Added

- **Reconnect reminders.** In workspaces connected before mentions and `/reactping`, connected people get a DM with a one-tap reconnect link: at most two, a week apart, and none once anyone in the workspace reconnects.

## [1.5.0] - 2026-11-25

### Added

- **Reconnect prompt.** Workspaces connected before mentions and `/reactping` see a Reconnect ReactPing button on the Home tab, which preselects their workspace, until anyone there reconnects.

## [1.4.0] - 2026-11-24

### Added

- **Mentions and `/reactping`.** Mention @ReactPing or type `/reactping` for a private menu, shown right where you asked (inline, or in the thread you mentioned it in): send a test notification, share ReactPing with teammates, or give feedback. `@ReactPing install` and `/reactping install` post a card any teammate can tap to connect their own account. Needs two more Slack permissions (`app_mentions:read`, `commands`); existing workspaces approve them by reconnecting.
- **Mobile onboarding.** Open ReactPing's Messages tab in the native Slack app after connecting, with a browser fallback and instructions for mobile notification timing.

### Changed

- **Install analytics.** PostHog records an install only when it can be tied to a website visit. Install totals come from ReactPing's own database.

## [1.3.0] - 2026-11-20

Website analytics.

### Added

- **Website analytics.** PostHog counts website visits, where they came from (including `?r=` short links), and completed installs. It never sees Slack messages. [2e6055e](https://github.com/ElliotDrel/reactping/commit/2e6055e)

## [1.2.0] - 2026-11-19

Next.js site.

### Changed

- **Next.js site.** The website and API run on Next.js with the same pages and links, and the site now says it runs no analytics or third-party scripts instead of no scripts at all. [aa118f2](https://github.com/ElliotDrel/reactping/commit/aa118f2) [e34dccd](https://github.com/ElliotDrel/reactping/commit/e34dccd)

## [1.1.2] - 2026-11-19

Changelog page.

### Changed

- **Changelog page.** reactping.com/changelog is formatted, and each change links to its commit. [3b0587a](https://github.com/ElliotDrel/reactping/commit/3b0587a)

## [1.1.1] - 2026-11-19

Mentions show by name.

### Fixed

- **Mentions in previews.** People and channels mentioned in a DM's message preview show by name, not as raw IDs like `@U0123ABCD`. [cb9b1ee](https://github.com/ElliotDrel/reactping/commit/cb9b1ee)

## [1.1.0] - 2026-11-19

Poll totals and outage alerts.

### Added

- **Poll totals.** DMs show the emoji's running total when more than one person used it, so polls are easy to follow. [b0848ad](https://github.com/ElliotDrel/reactping/commit/b0848ad)
- **Changelog.** This page, also kept as `CHANGELOG.md` in the source. [e32e1a2](https://github.com/ElliotDrel/reactping/commit/e32e1a2)
- **Outage diagnosis.** Every reaction's outcome is counted hourly, including why a DM failed. [a245822](https://github.com/ElliotDrel/reactping/commit/a245822) [c4bbb91](https://github.com/ElliotDrel/reactping/commit/c4bbb91)
- **Health check.** `/api/health` reports when DMs are failing or reactions have stopped arriving. [a245822](https://github.com/ElliotDrel/reactping/commit/a245822)
- **Outage alerts.** Failed DMs, new feedback, and a day without reactions alert the developer in Slack. [b0848ad](https://github.com/ElliotDrel/reactping/commit/b0848ad)

### Changed

- **Privacy policy.** Covers the hourly totals and feedback alerts. [b0848ad](https://github.com/ElliotDrel/reactping/commit/b0848ad)

## [1.0.0] - 2026-11-18

Public launch.

### Added

- **Message previews.** DMs include a one-line preview of the message that got the reaction. [7f9ddb0](https://github.com/ElliotDrel/reactping/commit/7f9ddb0)
- **Website.** How it works, Security (each claim linked to the source lines that prove it), Privacy, and a `/connect` step that explains workspaces and admin approval. [7bfe638](https://github.com/ElliotDrel/reactping/commit/7bfe638)
- **Feedback form.** Send feedback from the website, including from links in Slack. [ce35be3](https://github.com/ElliotDrel/reactping/commit/ce35be3)
- **Live totals.** The homepage shows workspaces connected and notifications sent. [ad684a3](https://github.com/ElliotDrel/reactping/commit/ad684a3)
- **Logo.** ReactPing has its own icon in Slack. [d38c62c](https://github.com/ElliotDrel/reactping/commit/d38c62c)
- **Demo video.** A 19-second walkthrough. [279d23c](https://github.com/ElliotDrel/reactping/commit/279d23c)
- **Search.** Search engines can index the site, with a sitemap, IndexNow, `llms.txt`, and structured data. [f05e145](https://github.com/ElliotDrel/reactping/commit/f05e145) [fb87e4f](https://github.com/ElliotDrel/reactping/commit/fb87e4f)
- **Support email.** Reach the developer without an account. [15a25de](https://github.com/ElliotDrel/reactping/commit/15a25de)

### Changed

- **New home.** Moved to reactping.com. [8989e03](https://github.com/ElliotDrel/reactping/commit/8989e03)
- **Free forever.** ReactPing is free forever and MIT licensed, with public source. [704fea3](https://github.com/ElliotDrel/reactping/commit/704fea3) [8586fa6](https://github.com/ElliotDrel/reactping/commit/8586fa6)
- **More workspaces.** "Add another workspace" goes straight to Slack's approval page. [1f68aa3](https://github.com/ElliotDrel/reactping/commit/1f68aa3)

### Fixed

- **Link previews.** Links to the site preview properly in iMessage, X, and Slack. [121e425](https://github.com/ElliotDrel/reactping/commit/121e425)
- **Testing flag.** A testing setting could take the app down. [dbfea12](https://github.com/ElliotDrel/reactping/commit/dbfea12)

## [0.1.0] - 2026-11-15

Pilot release.

### Added

- **Reaction DMs.** A DM when someone else reacts to your Slack message, showing who reacted, the emoji, and a link back. Your own reactions don't notify you. [e3f44f0](https://github.com/ElliotDrel/reactping/commit/e3f44f0)
- **Per person, per workspace.** Each person adds ReactPing for themselves. DMs stay in the workspace where the reaction happened. [5f6d336](https://github.com/ElliotDrel/reactping/commit/5f6d336)
- **Disconnect.** Disconnect from the app's Home tab. Uninstalling the app deletes the workspace's stored tokens. [5f6d336](https://github.com/ElliotDrel/reactping/commit/5f6d336)

[unreleased]: https://github.com/ElliotDrel/reactping/compare/v1.23.0...HEAD
[1.23.0]: https://github.com/ElliotDrel/reactping/compare/v1.22.0...v1.23.0
[1.22.0]: https://github.com/ElliotDrel/reactping/compare/v1.21.0...v1.22.0
[1.21.0]: https://github.com/ElliotDrel/reactping/compare/v1.20.0...v1.21.0
[1.20.0]: https://github.com/ElliotDrel/reactping/compare/v1.19.1...v1.20.0
[1.19.1]: https://github.com/ElliotDrel/reactping/compare/v1.19.0...v1.19.1
[1.19.0]: https://github.com/ElliotDrel/reactping/compare/v1.18.0...v1.19.0
[1.18.0]: https://github.com/ElliotDrel/reactping/compare/v1.17.0...v1.18.0
[1.17.0]: https://github.com/ElliotDrel/reactping/compare/v1.16.0...v1.17.0
[1.16.0]: https://github.com/ElliotDrel/reactping/compare/v1.15.0...v1.16.0
[1.15.0]: https://github.com/ElliotDrel/reactping/compare/v1.14.0...v1.15.0
[1.14.0]: https://github.com/ElliotDrel/reactping/compare/v1.13.1...v1.14.0
[1.13.1]: https://github.com/ElliotDrel/reactping/compare/v1.13.0...v1.13.1
[1.13.0]: https://github.com/ElliotDrel/reactping/compare/v1.12.0...v1.13.0
[1.12.0]: https://github.com/ElliotDrel/reactping/compare/v1.11.0...v1.12.0
[1.11.0]: https://github.com/ElliotDrel/reactping/compare/v1.10.1...v1.11.0
[1.10.1]: https://github.com/ElliotDrel/reactping/compare/v1.10.0...v1.10.1
[1.10.0]: https://github.com/ElliotDrel/reactping/compare/v1.9.1...v1.10.0
[1.9.1]: https://github.com/ElliotDrel/reactping/compare/v1.9.0...v1.9.1
[1.9.0]: https://github.com/ElliotDrel/reactping/compare/v1.8.0...v1.9.0
[1.8.0]: https://github.com/ElliotDrel/reactping/compare/v1.7.0...v1.8.0
[1.7.0]: https://github.com/ElliotDrel/reactping/compare/v1.6.0...v1.7.0
[1.6.0]: https://github.com/ElliotDrel/reactping/compare/v1.5.0...v1.6.0
[1.5.0]: https://github.com/ElliotDrel/reactping/compare/v1.4.0...v1.5.0
[1.4.0]: https://github.com/ElliotDrel/reactping/compare/v1.3.0...v1.4.0
[1.3.0]: https://github.com/ElliotDrel/reactping/compare/v1.2.0...v1.3.0
[1.2.0]: https://github.com/ElliotDrel/reactping/compare/v1.1.2...v1.2.0
[1.1.2]: https://github.com/ElliotDrel/reactping/compare/v1.1.1...v1.1.2
[1.1.1]: https://github.com/ElliotDrel/reactping/compare/v1.1.0...v1.1.1
[1.1.0]: https://github.com/ElliotDrel/reactping/compare/v1.0.0...v1.1.0
[1.0.0]: https://github.com/ElliotDrel/reactping/compare/v0.1.0...v1.0.0
[0.1.0]: https://github.com/ElliotDrel/reactping/releases/tag/v0.1.0
