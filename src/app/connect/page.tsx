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

      <main id="main" className="page wrap connect">
        <h1>Connect ReactPing to Slack</h1>
        <p className="lede">
          In Slack, check the workspace name in the top-right corner and select <strong>Allow</strong>. ReactPing will
          send you a welcome DM.
        </p>
        <ConnectButton />
        <p>By connecting, you agree to the terms of service.</p>
        <p className="actions">
          <a className="btn btn-quiet btn-small" href="/terms">
            Terms of service
          </a>
          <a className="btn btn-quiet btn-small" href="/privacy">
            Privacy policy
          </a>
        </p>
        <p>
          ReactPing asks to read reactions and @mentions, send messages, add /reactping and see workspace members so
          admins can manage invitations.
        </p>
        <details>
          <summary>Need help connecting?</summary>
          <p>
            <strong>On your phone?</strong> Open this page in Safari or Chrome and finish in the same browser. If that
            fails, connect on a computer.
          </p>
          <p>
            <strong>Need admin approval?</strong> Request it in Slack, then return here once approved.
          </p>
          <p>
            <strong>Multiple workspaces?</strong> Everyone connects for themselves. Repeat for each workspace where you
            want reaction DMs.
          </p>
        </details>
      </main>

      <Footer />
    </>
  );
}
