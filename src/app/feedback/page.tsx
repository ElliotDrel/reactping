import type { Metadata } from "next";
import { FeedbackForm } from "./feedback-form.tsx";
import { Footer, Header } from "../site.tsx";

// A form, not content: no canonical URL, so search engines skip it.
export const metadata: Metadata = {
  title: "Send feedback to ReactPing",
  description: "Send a bug report or idea directly to Elliot, the developer of ReactPing.",
  robots: "noindex, nofollow",
};

export default function Feedback() {
  return (
    <>
      <Header />

      <main id="main" className="page wrap">
        <h1>Send Elliot feedback</h1>
        <p className="lede">What's working, what's frustrating, or what do you wish ReactPing could do?</p>
        <FeedbackForm />
        <p className="hint">Need help? Email friends@reactping.com. We reply within 2 business days.</p>
      </main>

      <Footer />
    </>
  );
}
