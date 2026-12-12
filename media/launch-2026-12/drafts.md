# ReactPing launch drafts

These are earlier versions for future campaigns. Use the [Product Hunt record](product-hunt.md) and [Slack Marketplace copy](README.md#slack-marketplace) for the December launch. The launch video before this campaign is in Git history. Do not reuse old permission counts or tester names.

## Product Hunt

### Earlier tagline

Get a Slack DM when someone reacts to your message

### Description options

> Ever asked people to react with 👍 if they're coming, then kept checking Slack to see who responded? ReactPing sends you a DM whenever someone reacts to your message, with their name, the emoji and a link back. It's free and open source.

> Ask your team to react with 👍 if they're coming and you'll find yourself checking the same message all afternoon. ReactPing sends you a DM when someone reacts, with their name, the emoji and a link to your message. It's free and open source.

> Reactions get lost in busy channels. Get a DM with who reacted and a link back. Free forever.

### Earlier maker comment

Hey everyone, I'm Elliot.

I ask people to react to messages in Slack all the time. Usually I'm trying to figure out who's coming to something or getting people to vote on a date. By the time people respond, I've already scrolled past the message.

I wanted Slack to send me a DM whenever someone reacted.

It took me four weeks and three versions to build that. At one point I had a separate login, a dashboard and an inbox that combined reactions across all your workspaces. I deleted most of it when I realized I was building another inbox I'd have to remember to check.

[ReactPing](https://reactping.com) runs entirely inside Slack now. You connect your account and your teammates can keep using Slack exactly as they did before.

It's free forever and [open source](https://github.com/ElliotDrel/reactping).

I'd love to hear how you use reactions at work. What do you usually ask people to react to?

### Earlier Built With reviews

**Slack**

I ask people to react with 🙋 if they’re coming to an event. I wanted to know who said yes without scrolling back through the channel. Slack’s API lets ReactPing send me a DM with their name and a link to the original question. Nobody else has to install anything.

**Supabase**

The same person can use ReactPing in two Slack workspaces and disconnect from just one. With Postgres on Supabase, I can use the workspace ID and the member ID together as the key for each connection. That keeps the two accounts separate.

**Vercel**

ReactPing started out with a dashboard and a separate login. I deleted both. Now the website and the code that handles Slack events live in one Next.js project on Vercel. I can ship a change to the install page and its Slack callback together.

## Slack Marketplace

The first draft opened with a comparison to Slack's Activity tab. Slack already shows reactions there. Avoid saying Slack doesn't notify users. Keep the distinction specific to DMs.

> Slack lists reactions in its Activity tab. ReactPing sends you a DM for each reaction to a message you wrote. The DM shows the emoji and who reacted, with a link to the message and a one-line preview.
>
> Each person connects for themselves, and notifications stay in the workspace where the reaction happened. ReactPing doesn't store your messages or read channel history. Disconnecting from the Home tab deletes your connection data.
>
> Workspace admins can run /reactping admin to invite their team and see who hasn't connected.
>
> ReactPing is free and open source under the MIT license.

## Earlier video captions

- "React with 👍 if you're coming."
- "You've already moved on to another conversation."
- "ReactPing sends you a DM when someone reacts."

The footage shows 🙋. The approved version matches it and removes the old guarantee of delivery.
