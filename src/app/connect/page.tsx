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
          In Slack, check the workspace name in the top-right corner and select <strong>Allow</strong>. ReactPing will
          send you a welcome DM.
        </p>
        <ConnectButton />
        <p className="connect-help">
          <a className="btn btn-quiet btn-small" href="/help#install">
            Need help connecting?
          </a>
        </p>
        <small className="connect-legal">
          By connecting, you agree to the <a href="/terms">Terms of service</a>. See our{" "}
          <a href="/privacy">Privacy policy</a>.
        </small>
      </main>

      <Footer />
    </>
  );
}
