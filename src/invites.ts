import type { Store } from "./db.ts";
import type { SlackApi } from "./slack.ts";
import { log } from "./log.ts";
import { classifySlackError, USER_ID } from "./slack.ts";
import { installLink, type SlackMessage } from "./menu.ts";

const button = (label: string, action_id: string, url?: string) => ({
  type: "button" as const,
  text: { type: "plain_text" as const, text: label },
  action_id,
  ...(url ? { url } : {}),
});
const message = (text: string, buttons: ReturnType<typeof button>[]): SlackMessage => ({
  text,
  blocks: [
    { type: "section", text: { type: "mrkdwn", text } },
    { type: "actions", elements: buttons },
  ],
});

export function createInvites(
  store: Store,
  slack: Pick<SlackApi, "postMessage" | "workspaceMembers" | "workspaceMember">,
  site: string,
) {
  async function admin(team: string, user: string, token: string) {
    const person = await slack.workspaceMember(token, user);
    return person.active && person.admin && person.team === team;
  }
  async function members(team: string, token: string) {
    return (await slack.workspaceMembers(token)).filter((p) => p.active && p.team === team && USER_ID.test(p.id));
  }
  async function send(team: string, token: string, user: string, weekly: boolean) {
    if (!(await store.claimInvite(team, user, weekly))) return;
    const card = message(
      "Your workspace admin invited you to ReactPing. Connect to get a DM when someone reacts to your messages. You can stop invite reminders at any time.",
      [
        button("Connect to ReactPing", "rp_connect", installLink(site, team)),
        button("Don't remind me", "rp_invite_stop"),
      ],
    );
    try {
      await slack.postMessage(token, user, card.text, { blocks: card.blocks });
    } catch (error) {
      log("warn", "invite_failed", { error: classifySlackError(error).message });
    }
  }
  async function drain(team: string, token: string, roster?: Awaited<ReturnType<typeof members>>) {
    const weekly = (await store.inviteSettings(team)).weekly;
    const pending = await store.invitedUsers(team, weekly);
    if (!pending.length) return;
    const eligible = new Set((roster ?? (await members(team, token))).map((p) => p.id));
    const deadline = Date.now() + 15_000;
    for (const user of pending) {
      if (Date.now() >= deadline) break;
      if (eligible.has(user)) await send(team, token, user, weekly);
      else await store.removeInactiveInvite(team, user);
    }
  }
  async function controls(team: string, user: string, token: string, text = "Manage workspace invites") {
    const settings = await store.inviteSettings(team);
    const card = message(text, [
      button("Invite members now", "rp_invite_all"),
      button(
        settings.weekly ? "Stop weekly reminders" : "Enable weekly reminders",
        settings.weekly ? "rp_invite_weekly_off" : "rp_invite_weekly_on",
      ),
      button(
        settings.new_members ? "Stop new member invites" : "Invite new members",
        settings.new_members ? "rp_invite_new_off" : "rp_invite_new_on",
      ),
      button("Who hasn't connected?", "rp_invite_list"),
    ]);
    await slack.postMessage(token, user, card.text, { blocks: card.blocks });
  }
  return {
    async welcome(team: string, user: string, token: string) {
      if (await admin(team, user, token)) {
        const card = message("You're a workspace admin. Want to invite members to connect to ReactPing?", [
          button("Manage workspace invites", "rp_invite_manage"),
        ]);
        await slack.postMessage(token, user, card.text, { blocks: card.blocks });
      }
    },
    async action(team: string, user: string, action: string) {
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
        const people = await members(team, token);
        const pending = [];
        const connected = await store.connectedUsers(team);
        for (const person of people) if (!connected.has(person.id)) pending.push(person.id);
        const card = message(
          `Invite up to ${pending.length} members who haven't connected? Each will receive a connection link and can stop reminders.`,
          [button("Send invitations", "rp_invite_confirm"), button("Cancel", "rp_invite_manage")],
        );
        return slack.postMessage(token, user, card.text, { blocks: card.blocks });
      }
      if (action === "rp_invite_confirm") {
        const people = await members(team, token);
        await store.queueInvites(
          team,
          people.map((p) => p.id),
        );
        await drain(team, token, people);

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
        const pending = [];
        const connected = await store.connectedUsers(team);
        for (const person of await members(team, token)) if (!connected.has(person.id)) pending.push(`<@${person.id}>`);
        for (let start = 0; start < pending.length; start += 40)
          await slack.postMessage(
            token,
            user,
            "Members who haven't connected:\n" + pending.slice(start, start + 40).join("\n"),
          );
        if (!pending.length) await slack.postMessage(token, user, "All active workspace members have connected.");
      }
    },
    async joined(team: string, user: string) {
      const settings = await store.inviteSettings(team);
      if (!settings.new_members) return;
      const token = await store.workspaceBot(team);
      if (!token) return;
      const person = await slack.workspaceMember(token, user);
      if (person.active && person.team === team) await send(team, token, user, false);
    },
    async daily() {
      let failed = 0;
      await Promise.all(
        (await store.teams()).map(async (team) => {
          try {
            const token = await store.workspaceBot(team);
            if (token) await drain(team, token);
          } catch (error) {
            if (classifySlackError(error).message === "missing_scope") return;
            failed++;
            log("warn", "invite_workspace_failed", { error: classifySlackError(error).message });
          }
        }),
      );
      return failed === 0;
    },
  };
}
