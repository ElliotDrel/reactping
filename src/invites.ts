import type { Store } from "./db.ts";
import type { SlackApi, WorkspaceMember } from "./slack.ts";
import { log } from "./log.ts";
import { classifySlackError, USER_ID } from "./slack.ts";
import { installLink, type SlackMessage } from "./menu.ts";

const button = (label: string, action_id: string, url?: string, value?: string) => ({
  type: "button" as const,
  text: { type: "plain_text" as const, text: label, emoji: true },
  action_id,
  ...(url ? { url } : {}),
  ...(value ? { value } : {}),
});
const section = (text: string) => ({ type: "section" as const, text: { type: "mrkdwn" as const, text } });
const message = (text: string, buttons: ReturnType<typeof button>[]): SlackMessage => ({
  text,
  blocks: [section(text), { type: "actions", elements: buttons }],
});
/** A titled list of members, 40 mentions per section to stay under Slack's section length limit. */
const memberList = (title: string, users: string[]) => {
  const sections = [];
  for (let start = 0; start < users.length; start += 40)
    sections.push(
      section(
        (start ? "" : title + "\n") +
          users
            .slice(start, start + 40)
            .map((user) => "<@" + user + ">")
            .join(", "),
      ),
    );
  return sections;
};
/** Slack renders this in each viewer's timezone, e.g. "Nov 30 (3 days ago)". */
const when = (date: Date) =>
  `<!date^${Math.floor(date.getTime() / 1000)}^{date_short_pretty} ({ago})|${date.toISOString().slice(0, 10)} UTC>`;
const lastSent = (date?: Date) => (date ? `Last invitations sent ${when(date)}.` : "No invitations sent yet.");
const eligible = (person: WorkspaceMember, team: string) =>
  person.active && person.team === team && USER_ID.test(person.id);
/** `dm_failed`: invitation DMs Slack refused or that failed to send; `failed`: everything else that went wrong. */
const counts = () => ({ sent: 0, failed: 0, skipped: 0, dm_failed: 0 });

export function createInvites(
  store: Store,
  slack: Pick<SlackApi, "postMessage" | "workspaceMembers" | "workspaceMember" | "respond">,
  site: string,
  now: () => number = Date.now,
) {
  async function admin(team: string, user: string, token: string) {
    const person = await slack.workspaceMember(token, user);
    return eligible(person, team) && person.admin;
  }

  async function send(team: string, token: string, user: string, weekly: boolean) {
    const claimedAt = await store.claimInvite(team, user, weekly);
    if (!claimedAt) return "skipped";
    const card = message(
      "Your workspace admin invited you to ReactPing. Connect to get a DM when someone reacts to your messages. You can stop invite reminders at any time.",
      [
        button("Connect to ReactPing", "rp_connect", installLink(site, team)),
        button("Don't remind me", "rp_invite_stop"),
      ],
    );
    try {
      await slack.postMessage(token, user, card.text, { blocks: card.blocks });
      return "sent";
    } catch (error) {
      const failure = classifySlackError(error);
      // Explicit Slack refusals are safe to try later. Network failures and HTTP 5xx can be ambiguous.
      if (failure.message !== "request_failed" && !/^http_5[0-9]{2}$/.test(failure.message))
        await store.releaseInvite(team, user, claimedAt);
      if (failure.message === "missing_scope") throw error;
      log("warn", "invite_failed", { error: failure.message });
      return failure.kind === "rate_limited" ? "rate_limited" : "dm_failed";
    }
  }

  async function scan(team: string, token: string) {
    const pending = await store.pendingInviteScan(team);
    if (!pending) return;
    let page;
    try {
      page = await slack.workspaceMembers(token, pending.cursor ?? undefined);
    } catch (error) {
      if (pending.cursor && classifySlackError(error).message === "invalid_cursor") {
        await store.resetInviteScan(team, pending.cursor);
        return;
      }
      throw error;
    }
    await store.advanceInviteScan(
      team,
      pending.cursor,
      page.members.filter((person) => eligible(person, team)).map((person) => person.id),
      page.nextCursor,
    );
    return page.members;
  }

  /** Manual rounds send first invitations only; reminders come solely from the weekly schedule. */
  async function drain(team: string, token: string, roster: WorkspaceMember[] = [], manual = false) {
    const totals = counts();
    const weekly = !manual && (await store.inviteSettings(team)).weekly;
    const pending = await store.invitedUsers(team, weekly);
    const known = new Map(roster.map((person) => [person.id, person]));
    const deadline = now() + 15_000;
    for (const user of pending) {
      if (now() >= deadline) break;
      try {
        const person = known.get(user) ?? (await slack.workspaceMember(token, user));
        if (!eligible(person, team)) {
          await store.removeInactiveInvite(team, user);
          totals.skipped++;
          continue;
        }
        const outcome = await send(team, token, user, weekly);
        if (outcome === "rate_limited") {
          totals.failed++;
          break;
        }
        totals[outcome]++;
      } catch (error) {
        const failure = classifySlackError(error);
        if (failure.message === "missing_scope") throw error;
        totals.failed++;
        log("warn", "invite_member_failed", { error: failure.message });
        if (failure.kind === "rate_limited") break;
      }
    }
    return totals;
  }

  async function controlCard(team: string, notice?: string): Promise<SlackMessage> {
    const [settings, last] = await Promise.all([store.inviteSettings(team), store.lastInviteSent(team)]);
    const sections = [
      {
        text:
          ":outbox_tray: *Invite members*\nSee who hasn't connected and DM them a connection link. " + lastSent(last),
        action: button("📤 Review and invite", "rp_invite_list"),
      },
      {
        text:
          ":repeat: *Weekly invitation reminders: " +
          (settings.weekly ? "On" : "Off") +
          "*\nRemind invited members weekly until they connect or opt out.",
        action: button(
          settings.weekly ? "🟢 Turn off weekly reminders" : "⚪ Turn on weekly reminders",
          settings.weekly ? "rp_invite_weekly_off" : "rp_invite_weekly_on",
        ),
      },
      {
        text:
          ":wave: *Invite new members automatically: " +
          (settings.new_members ? "On" : "Off") +
          "*\nAutomatically DM a connection link to each new workspace member.",
        action: button(
          settings.new_members ? "🟢 Turn off new-member invites" : "⚪ Turn on new-member invites",
          settings.new_members ? "rp_invite_new_off" : "rp_invite_new_on",
        ),
      },
    ];
    const introduction =
      ":gear: *Workspace admin configuration*\n*Any Slack workspace admin or owner can edit these workspace-wide invitation settings.*";
    return {
      text: [notice, introduction, ...sections.map((item) => item.text)].filter(Boolean).join("\n\n"),
      blocks: [
        ...(notice ? [section(notice)] : []),
        section(introduction),
        ...sections.flatMap((item) => [section(item.text), { type: "actions" as const, elements: [item.action] }]),
      ],
    };
  }

  /**
   * One roster page of unconnected members, split by whether they have been invited, with the invite button only
   * when someone on the page is new. Invitation state comes from `sent_at` alone, so opt-outs stay private.
   */
  async function reviewPage(team: string, token: string, cursor?: string, notice?: string): Promise<SlackMessage> {
    const page = await slack.workspaceMembers(token, cursor);
    const connected = await store.connectedUsers(team);
    const pending = page.members
      .filter((person) => eligible(person, team) && !connected.has(person.id))
      .map((person) => person.id);
    const [invited, settings, last] = await Promise.all([
      store.invitedAmong(team, pending),
      store.inviteSettings(team),
      store.lastInviteSent(team),
    ]);
    const fresh = pending.filter((user) => !invited.has(user));
    const waiting = pending.filter((user) => invited.has(user));
    const paged = Boolean(cursor || page.nextCursor);
    const summary =
      ":outbox_tray: *Invite members*\n" +
      lastSent(last) +
      (settings.weekly
        ? " Weekly reminders are on: invited members get one reminder a week until they connect."
        : " Weekly reminders are off: each member gets one invitation.");
    const status = !pending.length
      ? paged
        ? "No unconnected members on this page."
        : ":tada: *Everyone in this workspace has connected.*"
      : !fresh.length
        ? (paged ? "*Everyone on this page has been invited.*" : "*Everyone who hasn't connected has been invited.*") +
          (settings.weekly ? "" : " Turn on weekly reminders to nudge them.")
        : undefined;
    const invite = paged
      ? "📤 Invite everyone not yet invited"
      : `📤 Invite ${fresh.length} member${fresh.length === 1 ? "" : "s"}`;
    const buttons = [
      ...(fresh.length ? [{ ...button(invite, "rp_invite_confirm"), style: "primary" as const }] : []),
      ...(pending.length && !fresh.length && !settings.weekly
        ? [button("⚪ Turn on weekly reminders", "rp_invite_weekly_on", undefined, "list")]
        : []),
      ...(page.nextCursor ? [button("➡️ Next members", "rp_invite_list", undefined, page.nextCursor)] : []),
      button("⬅️ Back to settings", "rp_invite_manage"),
    ];
    return {
      text: [
        notice,
        summary,
        status,
        pending.length && `Not invited yet: ${fresh.length}. Invited, not connected yet: ${waiting.length}.`,
      ]
        .filter(Boolean)
        .join("\n\n"),
      blocks: [
        ...(notice ? [section(notice)] : []),
        section(summary),
        ...(status ? [section(status)] : []),
        ...memberList(`*Not invited yet (${fresh.length})*`, fresh),
        ...memberList(`*Invited, not connected yet (${waiting.length})*`, waiting),
        { type: "actions", elements: buttons },
      ],
    };
  }

  return {
    async welcome(team: string, user: string, token: string) {
      try {
        if (await admin(team, user, token)) return await controlCard(team);
      } catch (error) {
        log("warn", "invite_welcome_unavailable", { error: classifySlackError(error).message });
      }
    },

    async action(
      team: string,
      user: string,
      action: string,
      value?: unknown,
      response?: string,
      alsoReply?: (card: SlackMessage) => Promise<void>,
    ) {
      const token = await store.workspaceBot(team);
      const reply = async (card: SlackMessage) => {
        // Replacements inherit the source message's visibility, including ephemeral channel controls.
        if (response) return slack.respond(response, card, { replaceOriginal: true });
        const results = await Promise.allSettled([
          token ? slack.postMessage(token, user, card.text, { blocks: card.blocks }) : undefined,
          alsoReply?.(card),
        ]);
        for (const result of results) if (result.status === "rejected") throw result.reason;
      };
      if (action === "rp_invite_stop") {
        await store.stopInvites(team, user);
        await reply({ text: "Invite reminders stopped for you in this workspace." });
        return;
      }
      if (!token) return;
      let authorized: boolean;
      try {
        authorized = await admin(team, user, token);
      } catch (error) {
        if (classifySlackError(error).message === "missing_scope") {
          const card = message("Reconnect ReactPing to enable workspace invite controls.", [
            button("Reconnect", "rp_connect", installLink(site, team)),
          ]);
          await reply(card);
          return;
        }
        throw error;
      }
      if (!authorized) return reply({ text: "Only workspace admins can manage invitations." });

      if (action === "rp_invite_manage") return reply(await controlCard(team));
      if (action === "rp_invite_confirm") {
        await store.startInviteScan(team);
        const roster = await scan(team, token);
        const totals = await drain(team, token, roster, true);
        // Neither notice depends on opt-outs: opted-out members are never queued for delivery.
        const more = Boolean(await store.pendingInviteScan(team)) || (await store.invitedUsers(team, false)).length > 0;
        const notice = totals.failed
          ? ":warning: *Some invitations couldn't be sent.* Members still under Not invited yet are retried in the next daily run."
          : ":white_check_mark: *Invitations sent.*" + (more ? " The rest go out automatically." : "");
        return reply(await reviewPage(team, token, undefined, notice));
      }
      if (action === "rp_invite_weekly_on" || action === "rp_invite_weekly_off") {
        await store.setInvites(team, "weekly", action.endsWith("_on"));
        const saved = ":white_check_mark: *Weekly reminder setting saved.*";
        return reply(
          value === "list" ? await reviewPage(team, token, undefined, saved) : await controlCard(team, saved),
        );
      }
      if (action === "rp_invite_new_on" || action === "rp_invite_new_off") {
        await store.setInvites(team, "new_members", action.endsWith("_on"));
        return reply(await controlCard(team, ":white_check_mark: *New-member invitation setting saved.*"));
      }
      // rp_invite_all is the retired "Invite members now" button, still present in older admin messages.
      if (action === "rp_invite_list" || action === "rp_invite_all") {
        if (value !== undefined && (typeof value !== "string" || value.length > 2000)) return;
        const cursor = action === "rp_invite_list" && typeof value === "string" ? value : undefined;
        let card;
        try {
          card = await reviewPage(team, token, cursor);
        } catch (error) {
          if (cursor && classifySlackError(error).message === "invalid_cursor") {
            card = message("This member page expired. Open the list again.", [
              button("Open member list", "rp_invite_list"),
            ]);
          } else throw error;
        }
        await reply(card);
      }
    },

    async joined(team: string, user: string) {
      const settings = await store.inviteSettings(team);
      if (!settings.new_members) return;
      const token = await store.workspaceBot(team);
      if (!token) return;
      const person = await slack.workspaceMember(token, user);
      if (eligible(person, team)) await send(team, token, user, false);
    },

    async daily() {
      /** `scanned` counts roster pages fetched. */
      const totals = { workspaces: 0, scanned: 0, ...counts() };
      await Promise.all(
        (await store.teams()).map(async (team) => {
          totals.workspaces++;
          try {
            const token = await store.workspaceBot(team);
            if (!token) return;
            const roster = await scan(team, token);
            if (roster) totals.scanned++;
            const result = await drain(team, token, roster);
            totals.sent += result.sent;
            totals.failed += result.failed;
            totals.skipped += result.skipped;
            totals.dm_failed += result.dm_failed;
          } catch (error) {
            const failure = classifySlackError(error);
            if (failure.message === "missing_scope") {
              await store.cancelInviteScan(team);
              totals.skipped++;
              return;
            }
            totals.failed++;
            log("warn", "invite_workspace_failed", { error: failure.message });
          }
        }),
      );
      return totals;
    },
  };
}
