import { WEBSITE_ANALYTICS_PURPOSES } from "../../website-analytics.ts";
import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "ReactPing privacy policy",
  description: "What ReactPing stores, why, which service providers process it, and how to delete it.",
  path: "/privacy",
});

export default function Privacy() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap prose">
        <h1>Privacy</h1>
        <p className="lede">
          No tracking of your Slack activity, and ReactPing never stores your messages. ReactPing is open source, so you
          can check everything below.
        </p>

        <h2>What we store</h2>
        <p>
          For each person who connects, in each workspace: the Slack workspace ID, user ID, workspace URL, encrypted
          access tokens, and when the connection was created and updated. That is what lets ReactPing recognize you and
          send your DMs. We also note which Slack permissions your workspace has granted ReactPing, and how many
          reminders to reconnect we've sent you (at most two) when a new feature needs a permission your workspace
          hasn't approved yet. For occasional announcements, we note the last one we sent you and whether you muted
          them. For workspace invitations, we store workspace settings, invited member IDs, the last invitation time, a
          30-day log of each invitation sent or attempted, reminder opt-outs, and how far ReactPing has read the
          workspace's member list. Admins can see which active members have connected and whether the rest were invited,
          never who opted out. In a workspace that hasn't approved ReactPing's member-list permission, anyone who opens
          Admin Configuration sees the invitation settings and how many members are connected, with no names.
        </p>
        <p>
          We track when you connect and when you disconnect, and keep hourly totals of reactions handled and DMs sent,
          with only the workspace ID, to catch outages and to show workspace admins how many reactions went to members
          who haven't connected. Workspace cleanup markers retain only the workspace ID, Slack event ID, and an event
          time and ordering number so a pending connection or repeated uninstall event cannot undo a removal. They
          contain no user IDs, tokens, or messages.
        </p>

        <h2>Feedback</h2>

        <p>
          Feedback goes through the form on this website. We store what you wrote, the name and email only if you give
          them, and whether you opened the form from ReactPing's link in Slack or from the website itself. Each new
          entry is also posted to the developer's private Slack channel so it gets read, unless it looks automated;
          those are kept for review instead.
        </p>

        <h2>What we don't store</h2>
        <p>
          From Slack: message text, files, channel history, names, email addresses, or reaction history. Your DMs stay
          in Slack.
        </p>

        <h2>How we use it</h2>
        <p>
          Only to deliver reaction notifications, send test notifications you ask for, answer when you @mention
          ReactPing or use /reactping (only you see those replies), post its install card where you ask, with a line
          naming you as the sharer, remind you to reconnect when a new feature needs it, send occasional announcements
          you can mute, send admin-requested workspace invitations, weekly connection reminders and new-member
          invitations, and manage your connection. Reaction notifications stay in the workspace where the reaction
          happened. No advertising or sale of data.
        </p>

        <h2>Security and cookies</h2>
        <p>
          Access tokens are encrypted with AES-256-GCM. While you add ReactPing, one signed, HttpOnly cookie links
          Slack's approval to your browser; it expires after 10 minutes and is cleared when you return. The website uses
          PostHog to measure {WEBSITE_ANALYTICS_PURPOSES}. It never records your screen or sessions, and ReactPing never
          tracks what you do in Slack. PostHog sets its own cookie and never receives your Slack messages or tokens.
        </p>

        <h2>Service providers</h2>
        <p>
          Vercel hosts the website and API. Supabase stores connection records. Slack sends reaction events and delivers
          DMs. PostHog measures {WEBSITE_ANALYTICS_PURPOSES}. They may keep operational logs such as IP addresses and
          request times. ReactPing's runtime logs contain workspace IDs and error codes, never tokens, authorization
          codes, or message content. Its operations log, kept for 30 days in ReactPing's private Supabase database, may
          also contain error text, stack traces, and Slack IDs; it never intentionally stores tokens, authorization
          codes, email addresses, or Slack message content.
        </p>

        <h2>Disconnect and delete</h2>
        <p>
          Select <strong>Disconnect</strong> in ReactPing's Home tab in Slack. That deletes your connection record and
          asks Slack to revoke your user token. We retain your invitation opt-out so disconnecting also stops future
          invitations. Other people's connections are unaffected. Removing ReactPing from a workspace deletes that
          workspace's connection and invitation records when Slack notifies us. Workspace-only connection events and
          cleanup markers remain to operate the service safely; they contain no user IDs or tokens.
        </p>
        <h2>How long we keep it</h2>
        <p>
          We keep your connection record while you're connected and delete it when you disconnect or your workspace
          removes ReactPing. A member's invitation record is deleted when they stop being an active member, and every
          invitation record and opt-out is deleted when the workspace removes ReactPing. Feedback stays until you ask us
          to delete it. The operations log, hourly reaction totals, and the invitation log are deleted after 30 days.
          Workspace-only connection events and cleanup markers have no end date because they keep a removal from being
          undone; they contain no user IDs or tokens. Service providers keep their own operational logs under their own
          retention policies.
        </p>
        <p>
          To see, export, transfer, or delete your data, including feedback, email friends@reactping.com or use the
          feedback form with your email address. We reply within 2 business days.
        </p>

        <h2>Delivery</h2>
        <p>
          Notifications are best effort. Missed reactions aren't replayed. The free-tier database may pause after about
          a week of low activity; notifications resume once it is restored.
        </p>

        <h2>Questions</h2>
        <p>
          Email friends@reactping.com, send feedback, or open a GitHub issue. Report security issues privately as the
          security policy describes.
        </p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href="mailto:friends@reactping.com">
            Email support
          </a>
          <a className="btn btn-quiet btn-small" href="/feedback">
            Send feedback
          </a>
          <a className="btn btn-quiet btn-small" href="https://github.com/ElliotDrel/reactping/issues">
            Open a GitHub issue
          </a>
          <a className="btn btn-quiet btn-small" href="https://github.com/ElliotDrel/reactping/blob/main/SECURITY.md">
            Security policy
          </a>
        </p>
      </main>

      <Footer />
    </>
  );
}
