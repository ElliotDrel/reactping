import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "ReactPing help: the /reactping menu and commands",
  description:
    "How to use ReactPing in Slack: open the menu with /reactping or @ReactPing, send a test notification, share ReactPing, connect, and manage workspace invitations as an admin.",
  path: "/help",
});

export default function Help() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap prose">
        <h1>ReactPing help</h1>
        <p className="lede">
          Type <code>/reactping</code> in a Slack channel or DM to open your private menu. If you see{" "}
          <strong>Connect</strong>, select it to get started.
        </p>
        <h2 id="menu">Manage ReactPing in Slack</h2>
        <p>
          You can also mention @ReactPing in a channel it belongs to. Other people can see your mention. Only you see
          the reply.
        </p>
        <p>
          Open ReactPing's <strong>Home</strong> tab for the same controls, plus options to disconnect or add another
          workspace.
        </p>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/menu.webp">
            <img
              src="/assets/help/menu.webp"
              width={518}
              height={505}
              alt="ReactPing menu with test, sharing, admin and feedback buttons."
            />
          </a>
          <figcaption>The menu in the pop-up window from ReactPing's Home tab.</figcaption>
        </figure>
        <h2 id="test">Send yourself a test notification</h2>
        <p>
          Type <code>/reactping test</code> or select <strong>Send test notification</strong>. Look for a sample DM from
          ReactPing. It won't count toward the notification total.
        </p>
        <h3>I'm not getting notifications</h3>
        <ol>
          <li>
            Check that you're connected in the workspace where you posted. Ask someone else to react to your message.
            Your own reactions are ignored by default.
          </li>
          <li>
            Send a test. If Slack can't deliver it, select <strong>Try again</strong>.
          </li>
          <li>
            If you got the DM but didn't see an alert, check Slack's notification settings on the device you use. Make
            sure notifications aren't paused.
          </li>
        </ol>
        <p>ReactPing can't resend notifications missed during an outage. Still stuck? Email friends@reactping.com.</p>
        <h2 id="share">Share ReactPing with a teammate</h2>
        <p>
          Type <code>/reactping share</code>. The shortcuts <code>/reactping invite</code> and{" "}
          <code>/reactping invites</code> work too.
        </p>
        <ul>
          <li>
            <strong>Post in #channel</strong> shares a card with everyone in the current channel. This option isn't
            available in one-to-one DMs.
          </li>
          <li>
            <strong>Send to someone</strong> lets you choose a person or channel. Everyone in a channel can see the
            card. If you choose a person, the card stays in your conversation with them.
          </li>
          <li>
            Copy the <strong>Install link</strong> to share it yourself.
          </li>
        </ul>
        <p>
          If Slack provides your name, the card shows it in plain text without tagging you. Each teammate selects{" "}
          <strong>Connect</strong> to get their own notifications.
        </p>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/share.webp">
            <img
              src="/assets/help/share.webp"
              width={518}
              height={446}
              loading="lazy"
              alt="Share ReactPing with a person or copy the install link."
            />
          </a>
          <figcaption>The Share page from the Home tab, which has no Post in #channel button.</figcaption>
        </figure>
        <h2 id="admin">Invite and manage workspace members</h2>
        <p>
          Workspace admins and owners can type <code>/reactping admin</code> or select{" "}
          <strong>Admin Configuration</strong>. ReactPing checks your role each time.
        </p>
        <p>
          Under <strong>Members</strong>, see who has connected and who still needs an invitation.{" "}
          <strong>Last invitations sent</strong> shows when the workspace last sent invitations. Select{" "}
          <strong>Next members</strong> for the next 200. Admins can't see who stopped reminders.
        </p>
        <p>
          <strong>Invite</strong> sends a first invitation to members who haven't connected or been invited. It skips
          anyone who chose <strong>Don't remind me</strong>. Both settings below are off by default.
        </p>
        <ul>
          <li>
            <strong>Weekly reminders</strong> go only to invited members until they connect or choose{" "}
            <strong>Don't remind me</strong>.
          </li>
          <li>
            <strong>Invite new members when they join</strong> sends each new member an invitation DM.
          </li>
        </ul>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/admin.webp">
            <img
              src="/assets/help/admin.webp"
              width={518}
              height={639}
              loading="lazy"
              alt="Admin Configuration with both invitation settings off."
            />
          </a>
          <figcaption>Admin Configuration with both settings off.</figcaption>
        </figure>
        <h2 id="install">Connect or reconnect your account</h2>
        <p>
          Type <code>/reactping install</code> and select <strong>Connect</strong>. If you reconnect, you'll keep your
          notifications and get a short confirmation DM. For another workspace, select{" "}
          <strong>Add to another workspace</strong> on the Home tab.
        </p>
        <p>
          <strong>On your phone?</strong> Open the connect page in Safari or Chrome and finish in the same browser. If
          that fails, connect on a computer.
        </p>
        <p>
          <strong>Why does Slack say “App not approved by Slack”?</strong> Slack hasn't approved ReactPing for its
          Marketplace. Review the permissions before connecting.
        </p>
        <p>
          <strong>Need admin approval?</strong> Request it in Slack, then connect once approved.
        </p>
        <p>
          <strong>Multiple workspaces?</strong> Everyone connects for themselves. Repeat for each workspace where you
          want reaction DMs.
        </p>
        <h2 id="faq">Troubleshooting</h2>
        <h3>Why can't I see workspace members?</h3>
        <p>
          ReactPing needs permission to check admin roles and list members. Select <strong>Reconnect ReactPing</strong>,
          approve in Slack, then run <code>/reactping admin</code> again.
        </p>
        <h3>How do I stop getting DMs?</h3>
        <p>
          Open ReactPing in Slack, go to <strong>Home</strong> and select <strong>Disconnect</strong>. To stop only
          invitation reminders, select <strong>Don't remind me</strong> on the invitation.
        </p>
        <h3>Does ReactPing save my messages?</h3>
        <p>No. It reads the message for a preview when available and doesn't save the text.</p>
        <p className="actions">
          <a className="btn btn-quiet" href="/security">
            Security
          </a>
          <a className="btn btn-quiet" href="/changelog">
            Changelog
          </a>
          <a className="btn btn-quiet" href="/feedback">
            Send feedback
          </a>
        </p>
      </main>

      <Footer />
    </>
  );
}
