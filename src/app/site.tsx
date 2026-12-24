// Shared page chrome and head tags. Every page is a static server component; none of this ships client code.
import type { Metadata } from "next";

export const SITE_URL = "https://reactping.com";
const SOCIAL_CARD = `${SITE_URL}/assets/social-card.png?v=3`;

/** Head tags for a shareable, indexable page: canonical URL plus complete link-preview tags. */
export function pageMetadata({ title, description, path }: { title: string; description: string; path: string }) {
  const url = `${SITE_URL}${path}`;
  return {
    title,
    description,
    alternates: { canonical: url },
    robots: "max-image-preview:large, max-snippet:-1, max-video-preview:-1",
    openGraph: {
      type: "website",
      siteName: "ReactPing",
      url,
      title,
      description,
      images: [
        {
          url: SOCIAL_CARD,
          width: 1200,
          height: 630,
          alt: "ReactPing: Get a DM when someone reacts to your Slack message.",
        },
      ],
    },
    twitter: { card: "summary_large_image", title, description, images: [SOCIAL_CARD] },
  } satisfies Metadata;
}

/** Skip link and site header. The connect page drops the nav and footer so nothing distracts from its one button. */
export function Header({ nav = true }: { nav?: boolean }) {
  return (
    <>
      <a className="skip-link" href="#main">
        Skip to content
      </a>
      <header className="site-header wrap">
        <a className="brand" href="/" aria-label="ReactPing home">
          <img src="/logo.svg" width="28" height="28" alt="" />
          <span>ReactPing</span>
        </a>
        {nav && (
          <nav aria-label="Main">
            <a className="nav-extra" href="/how-it-works">
              How it works
            </a>
            <a className="nav-extra" href="/help">
              Help
            </a>
            <a className="nav-extra" href="/security">
              Security
            </a>
            <a href="/feedback">Feedback</a>
            <a className="btn btn-small" href="/connect">
              Add to Slack
            </a>
          </nav>
        )}
      </header>
    </>
  );
}

export function Footer() {
  return (
    <footer className="site-footer wrap">
      <p>
        Free forever.{" "}
        <a className="btn btn-quiet btn-small" href="https://github.com/ElliotDrel/reactping/blob/main/LICENSE">
          MIT license
        </a>
      </p>
      <nav aria-label="Footer">
        <a className="btn btn-quiet btn-small" href="/">
          Home
        </a>
        <a className="btn btn-quiet btn-small" href="/how-it-works">
          How it works
        </a>
        <a className="btn btn-quiet btn-small" href="/help">
          Help
        </a>
        <a className="btn btn-quiet btn-small" href="/security">
          Security
        </a>
        <a className="btn btn-quiet btn-small" href="/privacy">
          Privacy
        </a>
        <a className="btn btn-quiet btn-small" href="/terms">
          Terms
        </a>
        <a className="btn btn-quiet btn-small" href="/feedback">
          Feedback
        </a>
        <a className="btn btn-quiet btn-small" href="/changelog">
          Changelog
        </a>
        <a className="btn btn-quiet btn-small" href="https://github.com/ElliotDrel/reactping">
          Source code
        </a>
        <a className="btn btn-quiet btn-small" href="https://elliotdrel.com/projects/reactping">
          Made by Elliot Drel
        </a>
      </nav>
    </footer>
  );
}
