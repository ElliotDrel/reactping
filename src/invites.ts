import type { Store } from "./db.ts";
import type { SlackApi, WorkspaceMember } from "./slack.ts";
import { log } from "./log.ts";
import { classifySlackError, USER_ID } from "./slack.ts";
import { installLink, type SlackMessage } from "./menu.ts";

const button = (label: string, action_id: string, url?: string, value?: string) => ({
  type: "button" as const,
  text: { type: "plain_text" as const, text: label },
  action_id,
  ...(url ? { url } : {}),
  ...(value ? { value } : {}),
});
const message = (text: string, buttons: ReturnType<typeof button>[]): SlackMessage => ({
  text,
  blocks: [
    { type: "section", text: { type: "mrkdwn", text } },
    { type: "actions", elements: buttons },
  ],
});
const eligible = (person: WorkspaceMember, team: string) =>
  person.active && person.team === team && USER_ID.test(person.id);
const counts = () => ({ sent: 0, failed: 0, skipped: 0 });

export function createInvites(
  store: Store,
  slack: Pick<SlackApi, "postMessage" | "workspaceMembers" | "workspaceMember">,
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
      return failure.kind === "rate_limited" ? "rate_limited" : "failed";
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

  async function drain(team: string, token: string, roster: WorkspaceMember[] = []) {
    const totals = counts();
    const weekly = (await store.inviteSettings(team)).weekly;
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
    const settings = await store.inviteSettings(team);
    const sections = [
      {
        text: ":outbox_tray: *Invite existing members*\nSend a connection link by DM to members who haven't connected. You'll confirm before invitations are sent. Members who stopped reminders are excluded.",
        action: button("Invite members now", "rp_invite_all"),
      },
      {
        text:
          ":repeat: *Weekly invitation reminders: " +
          (settings.weekly ? "On" : "Off") +
          "*\nRemind previously invited members once a week until they connect or choose Don't remind me. This does not send a first invitation to everyone. Turning this off stops future weekly reminders.",
        action: button(
          settings.weekly ? "Turn off weekly reminders" : "Turn on weekly reminders",
          settings.weekly ? "rp_invite_weekly_off" : "rp_invite_weekly_on",
        ),
      },
      {
        text:
          ":wave: *Invite new members automatically: " +
          (settings.new_members ? "On" : "Off") +
          "*\nDM a connection link to people when they join this workspace. Existing members aren't invited by this setting. Members can stop reminders at any time.",
        action: button(
          settings.new_members ? "Turn off new-member invites" : "Turn on new-member invites",
          settings.new_members ? "rp_invite_new_off" : "rp_invite_new_on",
        ),
      },
      {
        text: ":clipboard: *View connection status*\nSee which active members haven't connected, including members who stopped reminders. Their reminder preferences stay private.",
        action: button("View unconnected members", "rp_invite_list"),
      },
    ];
    const introduction =
      ":gear: *Workspace admin configuration*\nThese invitation settings apply to your entire Slack workspace. Only Slack workspace admins and owners can change them. *Any workspace admin or owner can edit these settings.* Each member still connects their own account.";
    return {
      text: [notice, introduction, ...sections.map((section) => section.text)].filter(Boolean).join("\n\n"),
      blocks: [
        ...(notice ? [{ type: "section" as const, text: { type: "mrkdwn" as const, text: notice } }] : []),
        { type: "section", text: { type: "mrkdwn", text: introduction } },
        ...sections.flatMap((section) => [
          { type: "section" as const, text: { type: "mrkdwn" as const, text: section.text } },
          { type: "actions" as const, elements: [section.action] },
        ]),
      ],
    };
  }

  async function controls(team: string, user: string, token: string, notice?: string) {
    const card = await controlCard(team, notice);
    await slack.postMessage(token, user, card.text, { blocks: card.blocks });
  }

  return {
    async welcome(team: string, user: string, token: string) {
      try {
        if (await admin(team, user, token)) return await controlCard(team);
      } catch (error) {
        log("warn", "invite_welcome_unavailable", { error: classifySlackError(error).message });
      }
    },

    async action(team: string, user: string, action: string, value?: unknown) {
      if (action === "rp_invite_stop") {
        await store.stopInvites(team, user);
        const token = await store.workspaceBot(team);
        if (token) await slack.postMessage(token, user, "Invite reminders stopped for you in this workspace.");
        return;
      }
      const token = await store.workspaceBot(team);
      if (!token) return;
      let authorized: boolean;
      try {
        authorized = await admin(team, user, token);
      } catch (error) {
        if (classifySlackError(error).message === "missing_scope") {
          const card = message("Reconnect ReactPing to enable workspace invite controls.", [
            button("Reconnect", "rp_connect", installLink(site, team)),
          ]);
          await slack.postMessage(token, user, card.text, { blocks: card.blocks });
          return;
        }
        throw error;
      }
      if (!authorized) return slack.postMessage(token, user, "Only workspace admins can manage invitations.");

      if (action === "rp_invite_manage") return controls(team, user, token);
      if (action === "rp_invite_all") {
        const card = message(
          "Invite workspace members who haven't connected? Each invitation includes a connection link and a way to stop reminders.",
          [button("Send invitations", "rp_invite_confirm"), button("Cancel", "rp_invite_manage")],
        );
        return slack.postMessage(token, user, card.text, { blocks: card.blocks });
      }
      if (action === "rp_invite_confirm") {
        await store.startInviteScan(team);
        const roster = await scan(team, token);
        await drain(team, token, roster);
        const card = message(
          "Invitations queued. Large batches continue in the daily run or when you select Send invitations again. Send weekly reminders until members connect? Members can stop reminders at any time.",
          [button("Yes, weekly", "rp_invite_weekly_on"), button("No reminders", "rp_invite_weekly_off")],
        );
        return slack.postMessage(token, user, card.text, { blocks: card.blocks });
      }
      if (action === "rp_invite_weekly_on" || action === "rp_invite_weekly_off") {
        await store.setInvites(team, "weekly", action.endsWith("_on"));
        const card = message("Automatically invite new workspace members?", [
          button("Yes", "rp_invite_new_on"),
          button("No", "rp_invite_new_off"),
        ]);
        return slack.postMessage(token, user, card.text, { blocks: card.blocks });
      }
      if (action === "rp_invite_new_on" || action === "rp_invite_new_off") {
        await store.setInvites(team, "new_members", action.endsWith("_on"));
        return controls(team, user, token, "Workspace invite settings saved.");
      }
      if (action === "rp_invite_list") {
        if (value !== undefined && (typeof value !== "string" || value.length > 2000)) return;
        let page;
        try {
          page = await slack.workspaceMembers(token, typeof value === "string" ? value : undefined);
        } catch (error) {
          if (value && classifySlackError(error).message === "invalid_cursor") {
            const card = message("This member page expired. Open the list again.", [
              button("Open member list", "rp_invite_list"),
            ]);
            return slack.postMessage(token, user, card.text, { blocks: card.blocks });
          }
          throw error;
        }
        const connected = await store.connectedUsers(team);
        const pending = page.members.filter((person) => eligible(person, team) && !connected.has(person.id));
        const text = pending.length
          ? "Members who haven't connected:\n" + pending.map((person) => "<@" + person.id + ">").join("\n")
          : "No unconnected members on this page.";
        const blocks: NonNullable<SlackMessage["blocks"]> = [
          {
            type: "section",
            text: { type: "mrkdwn", text: pending.length ? "Members who haven't connected:" : text },
          },
        ];
        for (let start = 0; start < pending.length; start += 40) {
          blocks.push({
            type: "section",
            text: {
              type: "mrkdwn",
              text: pending
                .slice(start, start + 40)
                .map((person) => "<@" + person.id + ">")
                .join("\n"),
            },
          });
        }
        if (page.nextCursor)
          blocks.push({
            type: "actions",
            elements: [button("Next members", "rp_invite_list", undefined, page.nextCursor)],
          });
        await slack.postMessage(token, user, text, { blocks });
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
      const totals = { workspaces: 0, ...counts() };
      await Promise.all(
        (await store.teams()).map(async (team) => {
          totals.workspaces++;
          try {
            const token = await store.workspaceBot(team);
            if (!token) return;
            const roster = await scan(team, token);
            const result = await drain(team, token, roster);
            totals.sent += result.sent;
            totals.failed += result.failed;
            totals.skipped += result.skipped;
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
