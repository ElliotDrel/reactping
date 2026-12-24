import { ConnectButton } from "./connect-button.tsx";
import { SlackPreview } from "./slack-preview.tsx";
import { Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "Add ReactPing to Slack",
  description: "Connect ReactPing to your Slack workspace to get a DM when someone reacts to your message.",
  path: "/connect",
});

export default function Connect() {
  return (
    <>
      <Header nav={false} />

      <main id="main" className="connect wrap">
        <div>
          <h1>Finish setup in Slack</h1>
          <p className="lede">
            Check your workspace, then select <strong>Allow</strong>. ReactPing will send you a welcome DM.
          </p>
          <ConnectButton />
          <p className="connect-fine">
            <a href="/help#install">Need help connecting?</a>
          </p>
          <p className="connect-fine">
            By connecting, you agree to the <a href="/terms">Terms of service</a>. See our{" "}
            <a href="/privacy">Privacy policy</a>.
          </p>
        </div>
        <SlackPreview />
      </main>
    </>
  );
}
