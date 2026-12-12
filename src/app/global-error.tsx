"use client";

import { useEffect } from "react";
import { posthog } from "posthog-js";

export default function GlobalError({ error }: { error: Error & { digest?: string } }) {
  useEffect(() => {
    posthog.captureException(error);
  }, [error]);

  return (
    <html lang="en">
      <body>
        <h1>We couldn't load this page.</h1>
        <p>
          Refresh the page to try again. If it still won't load, email{" "}
          <a className="btn btn-quiet" href="mailto:friends@reactping.com">
            friends@reactping.com
          </a>
          .
        </p>
        <a className="btn" href="/">
          Back to ReactPing
        </a>
      </body>
    </html>
  );
}
