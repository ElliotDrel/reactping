# ReactPing launch, December 2026

Product Hunt confirmed [ReactPing](https://www.producthunt.com/products/reactping?launch=reactping) for Sunday, December 13, 2026 at 12:01 a.m. Pacific (3:01 a.m. Eastern). See the [submission notes](marketplace.md) for the separate Slack review.

## Product Hunt

**Tagline**

Reaction notifications for Slack

**Description**

Reactions get lost in busy Slack channels. ReactPing sends you a DM with who reacted, the emoji, and a link back to your message. Free forever and open source.

### Maker comment

Hey everyone, I'm Elliot.

I ask people to react to messages in Slack all the time. Usually I'm trying to figure out who's coming to something or getting people to vote on a date. By the time people respond, I've already scrolled past the message.

I figured getting a DM when someone reacted would be pretty simple to build.

Four weeks and three versions later, I had built and deleted an entire dashboard, a login system and an inbox that combined reactions across workspaces. Somewhere along the way I'd given myself another place to check for notifications.

The version I ended up shipping lives entirely inside Slack. You connect your account once per workspace and your teammates don't need to install anything.

It's free forever and [open source](https://github.com/ElliotDrel/reactping). I also wrote about [what it took to build](https://elliotdrel.com/blog/building-reactping) if you're curious about the technical side.

I'd love to hear how you use reactions at work. Are there any reactions you'd specifically want to be notified about, or would you want them all?

### Product categories and links

Productivity, Team collaboration software and Slack apps. The open-source checkbox is separate from the Open Source launch tag.

- [Website](https://reactping.com)
- [Source code](https://github.com/ElliotDrel/reactping)
- [How it works](https://reactping.com/how-it-works)
- [Help](https://reactping.com/help)
- [Security](https://reactping.com/security)

### Built With founder reviews

**Slack**

I ask people to react with 🙋 if they’re coming to an event. I wanted to know who said yes without scrolling back through the channel. Slack’s API lets ReactPing send me a DM with their name and a link to the original question. Nobody else has to install anything.

**Supabase**

The same person can use ReactPing in two Slack workspaces and disconnect from just one. With Postgres on Supabase, I can use the workspace ID and the member ID together as the key for each connection. That keeps the two accounts separate.

**Vercel**

ReactPing started out with a dashboard and a separate login. I deleted both. Now the website and the code that handles Slack events live in one Next.js project on Vercel. I can ship a change to the install page and its Slack callback together.

## Slack Marketplace

**Short description**

Get a DM when someone reacts to your messages.

**Long description**

Sometimes a 👍 is the only reply you get to a question.

Slack shows reactions in your Activity tab. ReactPing sends you a DM when someone reacts to your message, so you don't have to keep checking.

Each DM shows who reacted, the emoji they used and a link back to your message. You'll also see a short preview when available.

Only people who want notifications need to connect. Your teammates can keep using Slack as usual, and your own reactions won't trigger a DM.

If you use multiple workspaces, connect each one separately. Notifications stay in the workspace where the reaction happened.

Workspace admins can use /reactping admin to invite teammates, set up weekly reminders and automatically invite new members.

ReactPing doesn't store your message text or read through your channel history. You can disconnect anytime from the Home tab in Slack.

ReactPing is free forever and open source.

## Media

- [Launch video](../launch-video/reactping-launch.mp4) and [caption source](../launch-video/launch.html). Run `npm install` in `media/launch-video`, then `node render.mjs video reactping-launch.mp4` on Windows with Chrome at `C:/Program Files/Google/Chrome/Application/chrome.exe` and FFmpeg on your path. Inspect new frames for names before publishing.
- [Homepage](gallery/1-website.png), [question](gallery/scene-6.png), [reactions](gallery/scene-9.6.png), [notification](gallery/scene-12.4.png). The demo and its source frames use example names. To render a listing with permission from everyone shown, put the original frames in the ignored folder `media/launch-video/preview/originals/` with the same filenames as `footage/`. Set `REACTPING_ORIGINALS=1` for the render process and write the file under `preview/`. Keep this alternate export out of version control. The homepage shows a snapshot of usage at capture time.
- [Menu](gallery/menu.png), [Share](gallery/share.png), [Admin](gallery/admin.png). These use the redacted help images. Keep the separate reviewer walkthrough private.
- [Working drafts](drafts.md)

## Distribution plan

- Before launch, verify the scheduled date and maker attribution. Test the homepage link and gallery on mobile. Check that the maker comment is queued only once.
- Sunday morning Eastern time, verify the public listing and first comment. Share the live link with people who asked for updates. In communities that allow launches, lead with the RSVP example and disclose that Elliot built the app. Ask for feedback. Do not ask for votes.
- Check comments at midday and again that evening. Collect examples of reactions people want to hear about.
- On Monday, compare Product Hunt referrals, install starts and completions with the preceding Sunday. Review new workspaces and first reaction deliveries separately. Record aggregate counts only.
