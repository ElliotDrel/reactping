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
          ReactPing sends you a Slack DM when someone reacts to your message. This page covers the ReactPing menu in
          Slack and each of its commands.
        </p>

        <h2 id="menu">Open the menu</h2>
        <p>
          Type <code>/reactping</code> in any channel or DM, or mention <strong>@ReactPing</strong> in a channel
          ReactPing is in. The menu is visible only to you. Buttons update the same message, and pages have a{" "}
          <strong>Main menu</strong> button to go back. Buttons in ReactPing's welcome DM open a new private page and
          keep the welcome. If you aren't connected yet, the menu shows a Connect button instead.
        </p>
        <p>
          The menu has <strong>Send test notification</strong>, <strong>Share ReactPing</strong>,{" "}
          <strong>Give feedback</strong>, and, for workspace admins, <strong>Admin Configuration</strong>. Each page
          ends with links to this page and the changelog. A command name ReactPing doesn't know opens the menu.
        </p>
        <p>
          ReactPing's <strong>Home</strong> tab in Slack has the same buttons, a short guide, and the Disconnect button.
          Its Admin Configuration and Send test notification buttons open their page in a pop-up window, and the buttons
          there update the same window.
        </p>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/menu.webp">
            <img
              src="/assets/help/menu.webp"
              width={518}
              height={505}
              alt="The ReactPing menu in Slack: You're connected, then buttons for Send test notification, Share ReactPing, Admin Configuration, and Give feedback, and a footer with /reactping, Help, and Changelog."
            />
          </a>
          <figcaption>The menu in the pop-up window from ReactPing's Home tab.</figcaption>
        </figure>

        <h2 id="test">/reactping test</h2>
        <p>
          Sends you a test DM that looks like a reaction notification, so you can see where notifications arrive. It
          doesn't count as a real notification. If the DM can't be sent, the menu says so and offers Try again.
        </p>

        <h2 id="share">/reactping share</h2>
        <p>
          Helps teammates connect their own accounts. <code>/reactping invite</code> and <code>/reactping invites</code>{" "}
          open the same page. From there you can:
        </p>
        <ul>
          <li>
            <strong>Post in #channel:</strong> posts a card with a Connect button that everyone in the channel can see,
            with a line saying you shared it. It isn't offered in one-to-one DMs.
          </li>
          <li>
            <strong>Send to someone:</strong> pick a person or channel, and ReactPing posts the card there, with the
            same line. A card sent to a person is visible only in your conversation with them.
          </li>
          <li>
            <strong>Install link:</strong> the page shows the link as text so you can copy it.
          </li>
        </ul>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/share.webp">
            <img
              src="/assets/help/share.webp"
              width={518}
              height={446}
              loading="lazy"
              alt="The Share ReactPing page in Slack: a Send to someone button, the install link, and a Main menu button."
            />
          </a>
          <figcaption>
            The Share page from the Home tab, which has no Post in #channel button. The workspace ID in the link is
            hidden.
          </figcaption>
        </figure>
        <p>
          The card is the only thing ReactPing ever posts for others to see. Everything else, including every menu page
          and every reply to a mention, is visible only to you. Each person who selects Connect connects their own
          account, once.
        </p>

        <h2 id="admin">/reactping admin</h2>
        <p>
          For workspace admins and owners. ReactPing checks your role with Slack each time. Anyone else who runs it gets
          the menu. Admin Configuration has:
        </p>
        <ul>
          <li>
            <strong>Weekly reminders for members who haven't connected:</strong> invited members get one reminder a week
            until they connect or select Don't remind me. Reminders go only to people who were already invited. While
            this is on, the page says so under the setting, or says that nobody has been invited yet.
          </li>
          <li>
            <strong>Invite new members when they join:</strong> each new workspace member gets an invitation DM.
          </li>
          <li>
            <strong>Members:</strong> who is Connected, who is Not invited yet, and who was Invited, with when
            invitations last went out. Slack lists up to 200 members at a time; use Next members for the rest.
          </li>
          <li>
            <strong>Invite:</strong> sends a first invitation to everyone not invited yet. It never sends a second
            invitation; reminders come only from the weekly setting. Members who chose Don't remind me are skipped. When
            members haven't connected but all have been invited, the page says "Everyone has been invited." instead.
          </li>
        </ul>
        <figure className="shot">
          <a className="shot-link" href="/assets/help/admin.webp">
            <img
              src="/assets/help/admin.webp"
              width={518}
              height={639}
              loading="lazy"
              alt="Admin Configuration in Slack: weekly reminders and new-member invitations, both off with Turn on buttons, then the member review showing everyone has connected, with the member's name hidden."
            />
          </a>
          <figcaption>Admin Configuration with both settings off. The member's name is hidden.</figcaption>
        </figure>
        <p>
          Both settings are off until an admin turns them on. Admins can't see who stopped reminders. If ReactPing can't
          see your workspace's members, the page shows the current settings and a <strong>Reconnect ReactPing</strong>{" "}
          button. Approve it in Slack, then run <code>/reactping admin</code> again.
        </p>

        <h2 id="install">/reactping install</h2>
        <p>
          Shows the Connect button for this workspace. Use it to connect, or to connect again when ReactPing asks you to
          reconnect, for example to turn on a new feature. Connecting again keeps your notifications and sends a short
          Reconnected DM instead of the welcome. To add ReactPing to a different workspace, use Add to another workspace
          on ReactPing's Home tab.
        </p>

        <h2 id="faq">FAQ</h2>
        <h3>Who can see the menu?</h3>
        <p>Only you. The one thing other people see is the share card, when you choose to post or send it.</p>
        <h3>How do I stop getting DMs?</h3>
        <p>
          Open ReactPing in Slack, go to <strong>Home</strong>, and select <strong>Disconnect</strong>. To stop
          invitation reminders only, select <strong>Don't remind me</strong> on the invitation.
        </p>
        <h3>I'm an admin and Admin Configuration asks me to reconnect.</h3>
        <p>
          ReactPing needs Slack's permission to see your workspace's members before it can confirm admins and list
          members. Select <strong>Reconnect ReactPing</strong>, approve, and run <code>/reactping admin</code> again.
        </p>
        <h3>Does ReactPing store my messages?</h3>
        <p>
          No. It reads the reacted-to message only to add a one-line preview to your DM and never stores it. The
          security page links each claim to the code.
        </p>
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
