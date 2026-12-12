import { Footer, Header, pageMetadata } from "../site.tsx";
export const metadata = pageMetadata({
  title: "ReactPing terms of service",
  description:
    "Terms for using ReactPing in Slack, including notification delivery, workspace invitations and disconnecting.",
  path: "/terms",
});
export default function Terms() {
  return (
    <>
      <Header />
      <main id="main" className="page wrap prose">
        <h1>ReactPing terms of service</h1>
        <p>
          By connecting ReactPing, you agree to these terms with Elliot Drel, who operates the hosted service. You can
          use ReactPing for free. The MIT license covers the source code.
        </p>
        <h2>Using ReactPing</h2>
        <p>
          Connect only your own Slack account in a workspace where you have permission to use the app. Follow your
          workspace rules and Slack's policies. Don't use ReactPing to spam or harass people, access someone else's
          data, or disrupt the service. I may suspend access to stop abuse or protect users.
        </p>
        <h2>Notifications and invitations</h2>
        <p>
          ReactPing sends you a Slack DM when someone else reacts to your message. The DM can include a short preview of
          what you wrote. Notifications can be delayed or lost. ReactPing doesn't replay missed notifications. If a
          decision matters, confirm it directly with your teammate.
        </p>
        <p>
          Workspace admins can invite members who haven't connected, turn on weekly reminders and invite new members
          automatically. Choose <strong>Don't remind me</strong> on an invitation to stop future invitations and
          reminders in that workspace. The privacy policy explains what ReactPing reads, stores and deletes.
        </p>
        <h2>Leaving ReactPing</h2>
        <p>
          Open ReactPing in Slack and select <strong>Home</strong> &gt; <strong>Disconnect</strong> to stop reaction DMs
          in that workspace. This deletes your connection record. ReactPing keeps an opt-out to prevent future
          invitations. Your workspace admin can remove the app for everyone.
        </p>
        <h2>Changes and support</h2>
        <p>
          I may change or discontinue the service. I'll post updated terms here and let connected users know about
          material changes before they take effect. If you disagree with a change, you can disconnect.
        </p>
        <p>Questions or data requests? Email friends@reactping.com.</p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href="/privacy">
            Privacy policy
          </a>
          <a className="btn btn-quiet btn-small" href="https://github.com/ElliotDrel/reactping/blob/main/LICENSE">
            MIT license
          </a>
          <a className="btn btn-quiet btn-small" href="mailto:friends@reactping.com">
            Email support
          </a>
        </p>
      </main>
      <Footer />
    </>
  );
}
