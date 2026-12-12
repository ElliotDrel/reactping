import { WEBSITE_ANALYTICS_PURPOSES } from "../../website-analytics.ts";
import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "What ReactPing can see in Slack",
  description:
    "See what ReactPing can read in Slack, why it needs five permissions, what admins see and how to check the source code.",
  path: "/security",
});

// Each link points at exact source lines; test/site.test.ts (SOURCE_LINKS) fails if those lines stop matching.
const CODE = "https://github.com/ElliotDrel/reactping/blob/main/";

export default function Security() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap prose">
        <h1>What ReactPing can see in Slack</h1>
        <p className="lede">
          ReactPing reads the message someone reacted to so it can include a short preview in your DM. It doesn't save
          your Slack message text or have permission to browse channel history.
        </p>
        <h2>Why five permissions?</h2>
        <ul>
          <li>
            <strong>Read reactions</strong> to know when someone reacts to your message.
          </li>
          <li>
            <strong>Send messages</strong> to deliver DMs and share invitations.
          </li>
          <li>
            <strong>Read @mentions</strong> to answer when you mention ReactPing.
          </li>
          <li>
            <strong>Add commands</strong> so you can use /reactping.
          </li>
          <li>
            <strong>See workspace members</strong> to check admin roles and manage invitations.
          </li>
        </ul>
        <p>ReactPing is open source. The links below take you to the relevant code.</p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}src/slack.ts#L5-L6`}>
            See the permissions
          </a>
        </p>

        <h2>Who can see my notifications?</h2>
        <p>
          ReactPing sends reaction DMs only to the author in the same workspace. Menu replies are private. If Slack
          provides your name, the shared card shows it in plain text without tagging you. Everyone in the channel can
          see it, whether you post there directly or choose the channel under <strong>Send to someone</strong>. If you
          choose a person, the card stays in your conversation with them.
        </p>
        <h2>What can admins see?</h2>
        <p>
          With member access, admins can see who has connected and who was invited. They can't see who stopped
          reminders. The workspace shows one date for the last invitations sent and a count of reactions to unconnected
          members’ messages over the last seven days.
        </p>
        <p>
          Admins can invite new members automatically and enable weekly reminders for invited members. Select{" "}
          <strong>Don't remind me</strong> on an invitation to stop them.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}src/handler.ts#L517-L551`}>
            See reaction handling
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/handler.ts#L436-L440`}>
            See new-member invitations
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/engagement.ts#L114-L335`}>
            See mention and command handling
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/slack.ts#L178-L295`}>
            See every Slack call it makes
          </a>
        </p>

        <h2>What gets saved?</h2>
        <p>
          ReactPing saves your Slack user and workspace IDs, workspace URL and encrypted access tokens to deliver DMs.
          It also keeps permission and notification settings. Feedback is stored separately.
        </p>
        <p>
          Invitation records include member IDs, invitation times and reminder preferences, even for people who never
          connect. ReactPing saves invitation settings and progress through the member list. The invitation log includes
          the recipient ID, reason and Slack delivery result for up to 30 days. Removing ReactPing deletes the log.
          Invitations still being sent at removal aren't added back.
        </p>
        <p>
          Hourly reaction totals and connection events identify the workspace, not individual members. To keep a removed
          connection from reappearing, ReactPing records the workspace ID, Slack event ID, time and event order without
          user IDs or tokens.
        </p>
        <p className="actions">
          <a
            className="btn btn-quiet btn-small"
            href={`${CODE}supabase/migrations/20261113000000_reactping_slack_installations.sql#L14-L24`}
          >
            See the connection table
          </a>
          <a
            className="btn btn-quiet btn-small"
            href={`${CODE}supabase/migrations/20261129000000_workspace_invites.sql#L2-L16`}
          >
            See invitation storage
          </a>
          <a
            className="btn btn-quiet btn-small"
            href={`${CODE}supabase/migrations/20261129210000_reactping_invite_batches.sql#L2-L8`}
          >
            See roster progress
          </a>
          <a
            className="btn btn-quiet btn-small"
            href={`${CODE}supabase/migrations/20261211180000_reactping_invite_log.sql#L10-L19`}
          >
            See the invitation log
          </a>
          <a
            className="btn btn-quiet btn-small"
            href={`${CODE}supabase/migrations/20261129230000_reactping_installation_lifecycle.sql#L6-L16`}
          >
            See cleanup markers
          </a>
        </p>

        <h2>Encrypted tokens</h2>
        <p>Slack access tokens are encrypted with AES-256-GCM before they're saved.</p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}src/db.ts#L193-L194`}>
            See the encryption
          </a>
        </p>

        <h2>Website analytics</h2>
        <p>
          The website measures {WEBSITE_ANALYTICS_PURPOSES} with PostHog, which sets its own cookie and never receives
          Slack messages or tokens. The site's security policy allows scripts only from this site and PostHog.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}vercel.json#L9-L10`}>
            See the policy
          </a>
        </p>

        <h2>What happens when I disconnect?</h2>
        <p>
          Select <strong>Disconnect</strong> in ReactPing's Home tab in Slack and your connection data is deleted. An
          invitation opt-out remains to stop future invitations. Full details are in the privacy policy.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href="/privacy">
            Read the privacy policy
          </a>
        </p>

        <p className="actions">
          <a className="btn btn-large" href="/connect">
            Add to Slack
          </a>
        </p>
      </main>

      <Footer />
    </>
  );
}
