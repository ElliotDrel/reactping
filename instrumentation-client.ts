// PostHog website analytics: page views, referrers, UTM tags, and ?r= short links. Off when the token isn't set.
import { posthog } from "posthog-js";

const token = process.env.NEXT_PUBLIC_POSTHOG_PROJECT_TOKEN;
const host = process.env.NEXT_PUBLIC_POSTHOG_HOST;

if (token && host) {
  posthog.init(token, {
    api_host: host,
    defaults: "2026-08-30",
    capture_exceptions: true,
    capture_performance: { web_vitals: true },
    // Keep analytics to visits, referrals, explicit install/feedback events, errors, and page speed.
    autocapture: false,
    capture_dead_clicks: false,
    capture_heatmaps: false,
    disable_surveys: true,
    // The privacy page promises no recordings of what visitors do.
    disable_session_recording: true,
    // reactping.com/?r=elliot counts like utm_source=elliot, so shared links stay short.
    custom_campaign_params: ["r"],
  });
}
