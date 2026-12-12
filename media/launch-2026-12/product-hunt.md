# ReactPing on Product Hunt · December 2026

[Launch](https://www.producthunt.com/products/reactping?launch=reactping) · [Editor](https://www.producthunt.com/posts/reactping/edit) · [Dashboard](https://www.producthunt.com/products/reactping/reactping/prelaunch) · [Earlier drafts](drafts.md#product-hunt)

For a relaunch, copy this file into the new launch folder. Update the dates, links and screenshots, and rewrite the maker comment around what changed. The [maker review](#maker-review) belongs to the product and was submitted separately.

## Launch settings

| Field                     | Saved value                                                                                                                                                                           |
| ------------------------- | ------------------------------------------------------------------------------------------------------------------------------------------------------------------------------------- |
| Product name              | ReactPing                                                                                                                                                                             |
| Scheduled launch          | Sunday, December 13, 2026 at 12:01 a.m. Pacific (3:01 a.m. Eastern)                                                                                                                   |
| Hunter and sole maker     | [Elliot Drel](https://www.producthunt.com/@elliotdrel) (`@elliotdrel`)                                                                                                                |
| Pricing                   | Free                                                                                                                                                                                  |
| Launch tags               | Slack, Productivity, Open Source                                                                                                                                                      |
| Product categories        | Productivity, Team collaboration software, Slack apps                                                                                                                                 |
| Open-source project       | Checked                                                                                                                                                                               |
| Primary website           | https://reactping.com                                                                                                                                                                 |
| GitHub                    | https://github.com/ElliotDrel/reactping                                                                                                                                               |
| Additional links in order | [GitHub](https://github.com/ElliotDrel/reactping), [How it works](https://reactping.com/how-it-works), [Help](https://reactping.com/help), [Security](https://reactping.com/security) |

We skipped investor introductions. We left the promo code, social profiles, MCP server, interactive demo and additional maker or hunter invites blank.

## Listing copy

**Tagline**

Reaction notifications for Slack

**Description**

Reactions get lost in busy Slack channels. ReactPing sends you a DM with who reacted, the emoji, and a link back to your message. Free forever and open source.

## Maker comment

Hey everyone, I'm Elliot.

I ask people to react to messages in Slack all the time. Usually I'm trying to figure out who's coming to something or getting people to vote on a date. By the time people respond, I've already scrolled past the message.

I figured getting a DM when someone reacted would be pretty simple to build.

Four weeks and three versions later, I had built and deleted an entire dashboard, a login system and an inbox that combined reactions across workspaces. Somewhere along the way I'd given myself another place to check for notifications.

The version I ended up shipping lives entirely inside Slack. You connect your account once per workspace and your teammates don't need to install anything.

It's free forever and [open source](https://github.com/ElliotDrel/reactping). I also wrote about [what it took to build](https://elliotdrel.com/blog/building-reactping) if you're curious about the technical side.

I'd love to hear how you use reactions at work. Are there any reactions you'd specifically want to be notified about, or would you want them all?

## Built With founder reviews

No alternative products were selected for these shoutouts.

**Slack**

Slack’s API made sending DMs the easiest part of building ReactPing.

**Supabase**

Supabase is the easiest way I’ve found to get Postgres up and running.

**Vercel**

Vercel is hands down the easiest way to deploy a Next.js app.

## Media

[Product Hunt logo](gallery/product-hunt-logo.png) · 480 × 480 transparent PNG with the blue speech bubble and yellow dot.

| Gallery order in the editor | File or URL                                                                                  | On-screen text                                                            |
| --------------------------- | -------------------------------------------------------------------------------------------- | ------------------------------------------------------------------------- |
| 1. Share preview            | [Homepage](gallery/1-website.png)                                                            | Reaction notifications for Slack                                          |
| 2. Question                 | [RSVP](gallery/scene-6.png)                                                                  | Who's coming? React with 🙋 if you can make it.                           |
| 3. Reactions                | [Responses](gallery/scene-9.6.png)                                                           | People start responding. You've already moved on to another conversation. |
| 4. Notification             | [DM](gallery/scene-12.4.png)                                                                 | ReactPing sends you a DM. See who reacted and jump back to your message.  |
| 5. Video                    | [ReactPing \| Reaction notifications for Slack](https://www.youtube.com/watch?v=kDfPXFxHLWM) | 19 seconds, 1920 × 1080, unlisted                                         |

The video opens with “ReactPing” and “Reaction notifications for Slack”, uses the three scene captions above, then closes with “ReactPing”, “Free forever”, “Open source”, “Add to Slack” and “reactping.com”. Product Hunt cleared the video input after saving and displayed the video in the gallery.

The launch used real names with permission. The [local demo](../launch-video/reactping-launch.mp4) and gallery copies use example names. See [render instructions](README.md#media) and [caption source](../launch-video/launch.html). Refresh the homepage counts before reusing the screenshot.

## Maker review

[Review 686477](https://www.producthunt.com/products/reactping/reviews?review=686477) · **5/5 overall** · Product Hunt confirmed submission on December 12, 2026 and marked it under moderation. We left the optional scores for ease of use, customization, reliability and value blank.

> **For future launches** — The review and AI answers below preserve the original wording. When describing delivery, say “ReactPing tries to send one DM per reaction. Delivery is best effort. ReactPing doesn’t retry failed notifications or replay missed ones.”

### Why is it fantastic?

I built ReactPing because I kept losing track of Slack messages where I’d asked people to vote on a date or tell me who was coming to an event. Now I get a DM with the person’s name, their emoji and a link back to my question. Nobody else has to install anything.

### What else did you consider?

Slack already shows reactions in Activity, but I had to remember to check it. I wanted the answer to come to me in Slack.

### What can be improved?

You can’t mute individual messages or emoji yet. Once connected, you'll get notifications whenever someone else reacts to your messages. You can disconnect from individual workspaces, but you can't filter by emoji, channel or message.

## AI questions

Product Hunt rotated the questions between sessions. These are the three we answered on submission. The mute controls answer appears in the review above.

### Does the message link take you directly to the original message?

Yes. The link in each ReactPing DM takes you straight to the original message in Slack.

### Can you group notifications to avoid too many direct messages?

Currently, you get one DM per reaction. If five people react to your message, you'll get five DMs in the same ReactPing conversation. There's no grouping or daily digest yet.

### Does ReactPing store message content or reaction data?

ReactPing reads your message to include a short preview in the notification, then discards it. We never store message content or individual reaction history. We keep hourly counts per workspace to monitor delivery and catch outages.

You can verify this yourself in our open-source code (https://github.com/ElliotDrel/reactping) or privacy policy (https://reactping.com/privacy).
