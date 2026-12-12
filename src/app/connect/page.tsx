import { ConnectButton } from "./connect-button.tsx";
import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "Add ReactPing to Slack",
  description: "Choose a Slack workspace and review the permissions ReactPing needs.",
  path: "/connect",
});

export default function Connect() {
  return (
    <>
      <Header nav={false} />

      <main id="main" className="page wrap">
        <h1>Connect ReactPing to Slack</h1>
        <p className="lede">
          On the next screen, check the workspace name in the top-right corner and select <strong>Allow</strong>. Look
          for a welcome DM from ReactPing in Slack.
        </p>
        <p>
          ReactPing asks to read reactions and @mentions, send messages, add /reactping and see workspace members so
          admins can manage invitations.
        </p>
        <p className="note">By connecting, you agree to the terms of service.</p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href="/terms">
            Terms of service
          </a>
          <a className="btn btn-quiet btn-small" href="/privacy">
            Privacy policy
          </a>
        </p>
        <ConnectButton />
        <p className="note">Everyone connects for themselves. Repeat for each workspace where you want reaction DMs.</p>
        <p className="note">
          <strong>Need admin approval?</strong> Request it in Slack, then come back here to connect once approved.
        </p>
        <p className="note">
          <strong>On your phone?</strong> Open this page in Safari or Chrome and finish in the same browser. If you get
          stuck, connect on a computer. Your DMs will also appear on your phone.
        </p>
      </main>

      <Footer />
    </>
  );
}
