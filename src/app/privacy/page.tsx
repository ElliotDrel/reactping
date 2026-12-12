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
          ReactPing doesn't save your Slack message text or individual reaction history. It keeps connection details,
          invitation records and hourly workspace totals. The website uses PostHog analytics.
        </p>
        <h2>Your Slack account</h2>
        <p>
          For each workspace you connect, we save your Slack user and workspace IDs, workspace URL, encrypted access
          tokens and the dates you connected and updated your connection. This lets ReactPing identify you and send DMs
          in the right workspace.
        </p>
        <p>
          We record which permissions the workspace granted and how many reminders we've sent you to reconnect for new
          permissions (up to two). We also record the last announcement sent to you and honor existing mute preferences.
        </p>
        <h2>Messages and reactions</h2>
        <p>
          ReactPing reads the message someone reacted to for a preview when available. We don't save Slack message text,
          files, channel history, names or email addresses from Slack. The DMs remain in Slack.
        </p>
        <p>
          ReactPing sends reaction alerts in the same workspace, delivers test DMs and privately answers @mentions,
          commands and button clicks. When you share an install card, it shows your name in plain text if Slack provides
          it. You may also get occasional announcements. We don't sell your data or use it for ads.
        </p>
        <p>
          We record connections and disconnections and count reactions handled and DMs sent each hour. These records
          include the workspace ID without user IDs. They help us detect outages and show admins the past seven days’
          total for reactions to messages from members who hadn't connected.
        </p>
        <h2>Invitations and admin access</h2>
        <p>
          Admins can invite workspace members, turn on weekly reminders for invitees and automatically invite new
          members. We store these settings, progress through the member list, invited member IDs, last invitation times
          and reminder opt-outs. We log invitation attempts and outcomes. If the workspace removes ReactPing while an
          invitation is being sent, we don't retain that attempt.
        </p>
        <p>
          Admins can see who has connected and whether other active members were invited, never who opted out. Without
          permission to read the member list, anyone who opens Admin Configuration sees settings and workspace totals
          without member names. These can include the connected member count, the date invitations last went out and the
          seven-day reaction count for unconnected members.
        </p>
        <h2>Feedback</h2>

        <p>
          We save your feedback and whether you opened the form from Slack or the website. We save your name and email
          only if you provide them. Feedback also goes to the developer's private Slack channel. If it looks automated,
          we hold it for review instead.
        </p>

        <h2>Security and website cookies</h2>
        <p>
          Access tokens are encrypted with AES-256-GCM. While you add ReactPing, one signed, HttpOnly cookie links
          Slack's approval to your browser; it expires after 10 minutes and is cleared when you return. PostHog sets a
          separate analytics cookie. It never records your screen or sessions and never receives Slack messages or
          tokens.
        </p>

        <h2>Service providers</h2>
        <p>
          Vercel hosts the website and API. Supabase stores connection records. Slack sends reaction events and delivers
          DMs. These providers and PostHog may keep operational logs such as IP addresses and request times.
        </p>
        <p>
          <strong>Website analytics.</strong> PostHog measures {WEBSITE_ANALYTICS_PURPOSES}.
        </p>
        <p>
          ReactPing's runtime logs contain workspace IDs and error codes, never tokens, authorization codes, or message
          content. Its operations log, kept for 30 days in ReactPing's private Supabase database, may also contain error
          text, stack traces, and Slack IDs; it never intentionally stores tokens, authorization codes, email addresses,
          or Slack message content.
        </p>

        <h2>Disconnect and delete</h2>
        <p>
          Select <strong>Disconnect</strong> in ReactPing's Home tab in Slack. That deletes your connection record and
          asks Slack to revoke your user token. We retain your invitation opt-out so disconnecting also stops future
          invitations. Other people's connections are unaffected. Removing ReactPing from a workspace deletes that
          workspace's connection and invitation records when Slack notifies us. We keep workspace connection events and
          removal records so a delayed event can't restore a removed connection. Removal records include the workspace
          ID, Slack event ID, time and event order, without user IDs or tokens.
        </p>
        <h2>How long we keep data</h2>
        <table>
          <thead>
            <tr>
              <th scope="col">Data</th>
              <th scope="col">Kept until</th>
            </tr>
          </thead>
          <tbody>
            <tr>
              <th scope="row">Connection</th>
              <td>You disconnect or the workspace removes ReactPing.</td>
            </tr>
            <tr>
              <th scope="row">Invitation records without an opt-out</th>
              <td>ReactPing detects an inactive member or the workspace removes ReactPing.</td>
            </tr>
            <tr>
              <th scope="row">Invitation opt-outs</th>
              <td>The workspace removes ReactPing.</td>
            </tr>
            <tr>
              <th scope="row">Invitation attempts</th>
              <td>30 days pass or the workspace removes ReactPing, whichever comes first.</td>
            </tr>
            <tr>
              <th scope="row">Operations log and hourly totals</th>
              <td>30 days pass.</td>
            </tr>
            <tr>
              <th scope="row">Feedback</th>
              <td>You ask us to delete it.</td>
            </tr>
            <tr>
              <th scope="row">Workspace connection events and removal records</th>
              <td>No end date.</td>
            </tr>
          </tbody>
        </table>
        <p>Service providers keep their own operational logs under their own retention policies.</p>
        <h2>Request a copy or delete your data</h2>
        <p>
          To see, export, transfer, or delete your data, including feedback, email friends@reactping.com or use the
          feedback form with your email address. We reply within 2 business days.
        </p>

        <h2>Delivery</h2>
        <p>
          If ReactPing is unavailable, you may miss notifications. We can't send them later. The free-tier database may
          pause after about a week of low activity; notifications resume once it is restored.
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
