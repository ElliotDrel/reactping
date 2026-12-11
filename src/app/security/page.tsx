import { WEBSITE_ANALYTICS_PURPOSES } from "../../website-analytics.ts";
import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "How ReactPing protects your messages",
  description:
    "ReactPing asks Slack for five permissions, never stores your messages, encrypts its tokens, and never tracks your Slack activity. Every claim links to the code.",
  path: "/security",
});

// Each link points at exact source lines; test/site.test.ts (SOURCE_LINKS) fails if those lines stop matching.
const CODE = "https://github.com/ElliotDrel/reactping/blob/main/";

export default function Security() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap prose">
        <h1>How ReactPing protects your messages</h1>
        <p className="lede">
          No tracking of your Slack activity, and your messages are never stored. You don't have to take our word for
          it: ReactPing is open source, and every claim below links to the exact code.
        </p>

        <h2>Five permissions</h2>
        <p>
          ReactPing asks Slack to see reactions, send messages as ReactPing, see messages that @mention ReactPing, and
          add the /reactping command, and read workspace members for admin-managed invitations. It can't read channel
          history.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}src/slack.ts#L5-L6`}>
            See the permissions
          </a>
        </p>

        <h2>Reactions and direct interactions</h2>
        <p>
          When someone reacts to your message, ReactPing checks it's someone else's reaction to your message in the same
          workspace, then sends your DM. It answers only when you @mention it, type /reactping, or tap its buttons, and
          workspace admins can see which members have connected and whether the rest were invited (where the workspace
          has approved ReactPing's member-list permission), never who stopped reminders. Admin-enabled invitations can
          arrive when you join, with weekly reminders until you connect or stop reminders.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}src/handler.ts#L517-L551`}>
            See reaction handling
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/handler.ts#L436-L440`}>
            See new-member invitations
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/engagement.ts#L100-L291`}>
            See mention and command handling
          </a>
          <a className="btn btn-quiet btn-small" href={`${CODE}src/slack.ts#L174-L285`}>
            See every Slack call it makes
          </a>
        </p>

        <h2>Minimal storage</h2>
        <p>
          For each connected person, we store Slack workspace and user IDs, the workspace URL, and encrypted access
          tokens. We also store workspace invitation settings and roster-scan progress, plus invitation timestamps and
          reminder opt-outs for invited members, including people who never connect, and a 30-day log of each invitation
          attempt with the member ID, why it was sent, and whether Slack accepted it. Connection events record the
          workspace ID; reaction counts are hourly totals per workspace, with no user IDs; feedback you send is kept
          separately. Workspace cleanup markers keep a workspace ID, Slack event ID, event time, and ordering number so
          pending connections and repeated uninstall events cannot undo a removal, without retaining user IDs or tokens.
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

        <h2>No tracking of your Slack activity</h2>
        <p>
          ReactPing never tracks what you do in Slack. The website measures {WEBSITE_ANALYTICS_PURPOSES} with PostHog,
          which sets its own cookie and never receives Slack messages or tokens. The site's security policy allows
          scripts only from this site and PostHog.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href={`${CODE}vercel.json#L9-L10`}>
            See the policy
          </a>
        </p>

        <h2>Leave any time</h2>
        <p>
          Select <strong>Disconnect</strong> in ReactPing's Home tab in Slack and your connection data is deleted. An
          invitation opt-out remains to stop future reminders. Full details are in the privacy policy.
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
