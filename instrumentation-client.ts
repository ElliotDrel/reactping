// PostHog website analytics: page views, clicks, referrers, UTM tags, ?r= short links, and errors. Off when the token isn't set.
import { posthog } from "posthog-js";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

if (token && host) {
  posthog.init(token, {
    api_host: host,
    defaults: "2026-08-30",
    capture_exceptions: true,
    capture_performance: { web_vitals: true },
    // Clicks only: no form change/submit autocapture. Autocapture and heatmaps still follow the PostHog project toggles.
    autocapture: { dom_event_allowlist: ["click"] },
    capture_dead_clicks: false,
    disable_surveys: true,
    // The privacy page promises no recordings of what visitors do.
    disable_session_recording: true,
    // reactping.com/?r=elliot counts like utm_source=elliot, so shared links stay short.
    custom_campaign_params: ["r"],
  });
}
