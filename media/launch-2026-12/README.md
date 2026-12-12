# ReactPing launch, December 2026

## Product Hunt

[December launch record](product-hunt.md) · [Listing copy](product-hunt.md#listing-copy) · [Maker comment](product-hunt.md#maker-comment) · [Built With](product-hunt.md#built-with-founder-reviews) · [Gallery and video](product-hunt.md#media) · [Review](product-hunt.md#maker-review) · [AI answers](product-hunt.md#ai-questions)

## Slack Marketplace

[Submission notes](marketplace.md)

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
