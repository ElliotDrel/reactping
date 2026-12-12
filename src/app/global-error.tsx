"use client";

import { useEffect } from "react";
import { posthog } from "posthog-js";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    posthog.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <head>
        <link rel="stylesheet" href="/assets/styles.css" />
      </head>
      <body>
        <main className="page wrap">
          <h1>We couldn't load this page.</h1>
          <p>Refresh the page to try again. If it still won't load, email friends@reactping.com.</p>
          <div className="actions">
            <a className="btn" href="/">
              Back to ReactPing
            </a>
            <a className="btn btn-quiet" href="mailto:friends@reactping.com">
              Email support
            </a>
          </div>
        </main>
      </body>
    </html>
  );
}
