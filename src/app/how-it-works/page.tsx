import { Footer, Header, pageMetadata } from "../site.tsx";

export const metadata = pageMetadata({
  title: "How ReactPing works: Slack reaction notifications",
  description:
    "How ReactPing sends you a Slack DM when someone reacts to your message: setup, what triggers a DM, what it shows, and how to disconnect.",
  path: "/how-it-works",
});

export default function HowItWorks() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap prose">
        <h1>How ReactPing works</h1>
        <p className="lede">
          You ask who's coming to dinner. By the time people start reacting, you've scrolled past the message. ReactPing
          sends you a DM for each reaction.
        </p>
        <h2>What does the DM look like?</h2>
        <div className="ping-dm">
          <p className="ping-from">
            <strong>ReactPing</strong> <span>now</span>
          </p>
          <p>
            <span className="mention">@Sam</span> reacted 👍 to <span className="fake-link">your message</span> · 6 👍
            total
          </p>
          <p className="ping-quote">“Who's coming to dinner Thursday? React with 👍 if you're in.”</p>
        </div>
        <p>
          Select <strong>your message</strong> in the DM to go back to the conversation. When available, ReactPing
          includes a short preview and a running total if more than one person used the same emoji.
        </p>
        <h2>Which reactions will I hear about?</h2>
        <p>
          ReactPing sends a DM for each emoji someone else adds to your message, even if they don't use ReactPing. Your
          own reactions are ignored by default. DMs stay in the workspace where you posted.
        </p>
        <p>
          Slack also lists reactions in Activity. Your Slack notification settings determine when a DM alerts you on
          your phone or computer.
        </p>
        <a className="btn btn-quiet" href="https://slack.com/help/articles/360025446073-Guide-to-Slack-notifications">
          Slack's notification guide
        </a>
        <h2>How do I get started?</h2>
        <p>
          Choose <strong>Add to Slack</strong>, pick your workspace and select <strong>Allow</strong>. If you need admin
          approval, request it in Slack and connect once approved. Repeat for each workspace you use.
        </p>
        <p>
          Look for a welcome DM. To check your setup, type <code>/reactping test</code> in Slack. If ReactPing is
          unavailable, you may miss notifications. It won't send them later.
        </p>
        <h2>How do I disconnect?</h2>
        <p>
          Open ReactPing in Slack, go to <strong>Home</strong> and select <strong>Disconnect</strong>. This stops
          reaction DMs and future invitations in that workspace.
        </p>
        <p className="actions">
          <a className="btn btn-large" href="/connect">
            Add to Slack
          </a>
          <a className="btn btn-quiet" href="/security">
            See permissions and security details
          </a>
        </p>
      </main>

      <Footer />
    </>
  );
}
