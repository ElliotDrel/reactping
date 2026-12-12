import { publicStats } from "../public-stats.ts";
import { UsageStats } from "./usage-stats.tsx";
import { Footer, Header, pageMetadata, SITE_URL, SOCIAL_CARD } from "./site.tsx";

const DESCRIPTION =
  "Get a DM when someone reacts to your Slack message. See who reacted, which emoji they used, and jump back to the conversation. Free forever.";

export const metadata = pageMetadata({
  title: "ReactPing: reaction notifications for Slack",
  description: DESCRIPTION,
  path: "/",
});

/** The visible FAQ and the FAQPage structured data come from this one list, so they can't drift apart. */
const FAQ: [question: string, answer: string][] = [
  ["Doesn't Slack already do this?", "Slack lists reactions in Activity. ReactPing sends a DM."],
  ["Does everyone need ReactPing?", "Only people who want DMs."],
  ["Who sees my notifications?", "Only you."],
  ["Will my own reactions trigger DMs?", "By default, ReactPing ignores them."],
  ["Can I connect multiple workspaces?", "Connect each separately. DMs stay in the original workspace."],
  ["Is it free?", "Yes. No ads or subscriptions."],
  ["Need admin approval?", "Request it in Slack, then connect once approved."],
  [
    "How do I disconnect?",
    "Select Disconnect on ReactPing’s Home tab. ReactPing deletes your connection but keeps your invitation opt-out.",
  ],
];

const STRUCTURED_DATA = {
  "@context": "https://schema.org",
  "@graph": [
    { "@type": "WebSite", "@id": `${SITE_URL}/#website`, name: "ReactPing", url: `${SITE_URL}/` },
    {
      "@type": "WebApplication",
      "@id": `${SITE_URL}/#app`,
      name: "ReactPing",
      url: `${SITE_URL}/`,
      description: DESCRIPTION,
      applicationCategory: "BusinessApplication",
      operatingSystem: "Slack",
      image: SOCIAL_CARD,
      isAccessibleForFree: true,
      offers: { "@type": "Offer", price: "0", priceCurrency: "USD" },
      license: "https://opensource.org/licenses/MIT",
      sameAs: ["https://github.com/ElliotDrel/reactping"],
      author: { "@type": "Person", name: "Elliot Drel", url: "https://elliotdrel.com/" },
    },
    {
      "@type": "FAQPage",
      mainEntity: FAQ.map(([name, text]) => ({
        "@type": "Question",
        name,
        acceptedAnswer: { "@type": "Answer", text },
      })),
    },
  ],
};

// Keep the homepage crawlable and fast while refreshing its server-rendered usage totals.
export const revalidate = 300;

export default async function Home() {
  const stats = await publicStats();
  return (
    <>
      <script
        type="application/ld+json"
        // JSON-LD is data, not code; escaping "<" keeps it from ever closing the script element.
        dangerouslySetInnerHTML={{ __html: JSON.stringify(STRUCTURED_DATA).replace(/</g, "\\u003c") }}
      />
      <Header />

      <main id="main">
        <section className="hero wrap">
          <div className="hero-copy">
            <h1>Get a DM when someone reacts to your Slack message.</h1>
            <p className="lede">
              Sometimes a 👍 is the only reply you get. See who reacted and jump back to the conversation.
            </p>
            <a className="btn btn-large" href="/connect">
              Add to Slack
            </a>
            <p className="hint">Free forever. Open source.</p>
            <UsageStats stats={stats} />
          </div>

          <figure className="ping" aria-label="Example reaction DM">
            <span className="ping-emoji" aria-hidden="true">
              👍
            </span>
            <div className="ping-dm">
              <p className="ping-from">
                <strong>ReactPing</strong> <span>now</span>
              </p>
              <p>
                <span className="mention">@Sam</span> reacted 👍 to <span className="fake-link">your message</span>
              </p>
              <p className="ping-quote">"Are we good to send this to the client?"</p>
            </div>
          </figure>
        </section>

        <section className="how wrap" aria-labelledby="how-heading">
          <h2 id="how-heading">How it works</h2>
          <ol className="how-steps">
            <li>
              <strong>Connect to Slack.</strong> Choose your workspace.
            </li>
            <li>
              <strong>Post as usual.</strong> Teammates don't need ReactPing.
            </li>
            <li>
              <strong>Get a DM.</strong> Follow the link to your message.
            </li>
          </ol>
          <p>
            <a className="btn btn-quiet" href="/how-it-works">
              See an example
            </a>
          </p>
        </section>

        <section className="privacy" id="privacy" aria-labelledby="privacy-heading">
          <div className="wrap">
            <h2 id="privacy-heading">ReactPing doesn't save your Slack message text.</h2>
            <p className="privacy-intro">It reads the message for a preview when available.</p>
            <dl className="claims">
              <div>
                <dt>Five permissions</dt>
                <dd>Reactions, @mentions, sending messages, /reactping and workspace members for invitations.</dd>
              </div>
              <div>
                <dt>What gets saved?</dt>
                <dd>Examples include encrypted tokens, invitation records and hourly workspace totals.</dd>
              </div>
            </dl>
            <p>
              <a className="btn btn-quiet" href="/security">
                Review permissions
              </a>{" "}
              <a className="btn btn-quiet" href="/privacy">
                Full privacy policy
              </a>
            </p>
          </div>
        </section>

        <section className="faq wrap" id="questions" aria-labelledby="questions-heading">
          <h2 id="questions-heading">Questions</h2>
          <dl className="claims">
            {FAQ.map(([question, answer]) => (
              <div key={question}>
                <dt>{question}</dt>
                <dd>{answer}</dd>
              </div>
            ))}
          </dl>
        </section>

        <section className="feedback-band wrap" aria-labelledby="founder">
          <h2 id="founder">Why I built ReactPing</h2>
          <blockquote cite="https://elliotdrel.com/blog/building-reactping">
            <p>
              “I ask Slack channels to react all the time: react if you’re coming, react with your vote. Then the
              answers pile up on a message I’ve already scrolled past.”
            </p>
          </blockquote>
          <p>Elliot Drel</p>
          <a className="btn btn-quiet" href="https://elliotdrel.com/blog/building-reactping">
            How I built ReactPing
          </a>
        </section>
        <section className="feedback-band wrap" id="feedback" aria-labelledby="feedback-heading">
          <h2 id="feedback-heading">What would you change?</h2>
          <p>Report a bug or suggest a feature.</p>
          <a className="btn btn-quiet btn-large" href="/feedback">
            Send feedback
          </a>
        </section>

        <section className="cta wrap" aria-labelledby="cta-heading">
          <h2 id="cta-heading">Get reaction DMs.</h2>
          <a className="btn btn-large" href="/connect">
            Add to Slack
          </a>
        </section>
      </main>

      <Footer />
    </>
  );
}
