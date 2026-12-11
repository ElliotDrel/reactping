import type { InviteScan, Store } from "./db.ts";
import type { SlackApi, WorkspaceMember } from "./slack.ts";
import { log } from "./log.ts";
import { classifySlackError, USER_ID } from "./slack.ts";
import {
  button,
  context,
  installLink,
  mainMenu,
  mainMenuButton,
  menuModal,
  page,
  section,
  type Block,
  type SlackMessage,
} from "./menu.ts";

/** Whether someone can use Admin Configuration; `reconnect` means the bot can't check (no `users:read`). */
export type Role = "admin" | "member" | "reconnect";

const plainButton = (text: string, action_id: string, extra: { url?: string; value?: string } = {}) => ({
  type: "button" as const,
  text: { type: "plain_text" as const, text, emoji: true },
  action_id,
  ...extra,
});
const toggle = (text: string, label: string, action_id: string): Block => ({
  type: "section",
  text: { type: "mrkdwn", text },
  accessory: plainButton(label, action_id),
});
/** A titled list of members, 40 mentions per section to stay under Slack's section length limit. */
const memberList = (title: string, users: string[]) => {
  if (!users.length) return [section(title + "\nNone")];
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
/** Reactions in the last 7 days that ReactPing couldn't deliver because the author hasn't connected. */
const missedLine = (n: number) =>
  `Last 7 days: ${n} ${n === 1 ? "reaction" : "reactions"} went to members who haven't connected.`;
const lastSent = (date?: Date) => (date ? `Last invitations sent ${when(date)}` : "No invitations sent yet");
const eligible = (person: WorkspaceMember, team: string) =>
  person.active && person.team === team && USER_ID.test(person.id);
/** `dm_failed`: invitation DMs Slack refused or that failed to send; `failed`: everything else that went wrong. */
const counts = () => ({ sent: 0, failed: 0, skipped: 0, dm_failed: 0 });
const missingScope = (error: unknown) => classifySlackError(error).message === "missing_scope";

export function createInvites(
  store: Store,
  slack: Pick<SlackApi, "postMessage" | "workspaceMembers" | "workspaceMember" | "respond" | "updateView">,
  site: string,
  now: () => number = Date.now,
) {
  async function admin(team: string, user: string, token: string) {
    const person = await slack.workspaceMember(token, user);
    return eligible(person, team) && person.admin;
  }

  /** The existing admin check. It needs `users:read`; without it nobody gets settings until someone reconnects. */
  async function role(team: string, user: string, token: string): Promise<Role> {
    try {
      return (await admin(team, user, token)) ? "admin" : "member";
    } catch (error) {
      if (missingScope(error)) return "reconnect";
      throw error;
    }
  }

  const reconnectButton = (team: string) =>
    button("Reconnect ReactPing", "rp_connect", { url: installLink(site, team), style: "primary" });
  /**
   * Without `users:read` nobody can be confirmed as an admin, so nothing can change. The page shows read-only status
   * from ReactPing's own data (no member names) and one-click Reconnect.
   */
  async function reconnectPage(team: string): Promise<SlackMessage> {
    const [settings, last, connected, missed] = await Promise.all([
      store.inviteSettings(team),
      store.lastInviteSent(team),
      store.connectedUsers(team),
      store.missedReactions(team),
    ]);
    const status = [
      `Weekly reminders for members who haven't connected: *${settings.weekly ? "On" : "Off"}*`,
      `Invite new members when they join: *${settings.new_members ? "On" : "Off"}*`,
      `Connected members: *${connected.size}*`,
      ...(last ? [`Last invitations sent ${when(last)}`] : []),
      ...(missed ? [missedLine(missed)] : []),
    ].join("\n");
    const text = "Reconnect ReactPing to list members and change these settings.";
    return page(
      site,
      "Admin Configuration",
      [section(status), section(text), reconnectButton(team), mainMenuButton()],
      text,
    );
  }

  /**
   * One invitation DM attempt, recorded in `invite_log`. A claim that replaces an earlier one is a weekly reminder;
   * a first invitation is `new_member` when someone just joined, else part of an admin's round.
   */
  async function send(team: string, token: string, user: string, weekly: boolean, newMember = false) {
    const claim = await store.claimInvite(team, user, weekly);
    const kind = (claim ? claim.prior : weekly) ? "weekly" : newMember ? "new_member" : "manual";
    const record = (result: "sent" | "failed" | "skipped", error?: string) =>
      store
        .logInvite(team, user, kind, result, error)
        .catch((failure: unknown) => log("warn", "invite_log_failed", { error: (failure as Error)?.name }));
    if (!claim) {
      await record("skipped");
      return "skipped";
    }
    const text =
      "Your workspace admin invited you to ReactPing. Connect to get a DM when someone reacts to your messages. You can stop invite reminders at any time.";
    const blocks: Block[] = [
      section(text),
      {
        type: "actions",
        elements: [
          plainButton("Connect to ReactPing", "rp_connect", { url: installLink(site, team) }),
          plainButton("Don't remind me", "rp_invite_stop"),
        ],
      },
    ];
    try {
      await slack.postMessage(token, user, text, { blocks });
      await record("sent");
      return "sent";
    } catch (error) {
      const failure = classifySlackError(error);
      // Explicit Slack refusals are safe to try later. Network failures and HTTP 5xx can be ambiguous.
      // Released before logging, so a crash between the two can lose a log row but never strand the claim.
      try {
        if (failure.message !== "request_failed" && !/^http_5[0-9]{2}$/.test(failure.message))
          await store.releaseInvite(team, user, claim);
      } finally {
        await record("failed", failure.message);
      }
      if (failure.message === "missing_scope") throw error;
      log("warn", "invite_failed", { error: failure.message });
      return failure.kind === "rate_limited" ? "rate_limited" : "dm_failed";
    }
  }

  /** One roster page of the given scan (read by the caller, so it knows which scan to cancel on failure). */
  async function scan(team: string, token: string, pending: InviteScan | undefined) {
    if (!pending) return;
    let roster;
    try {
      roster = await slack.workspaceMembers(token, pending.cursor ?? undefined);
    } catch (error) {
      if (pending.cursor && classifySlackError(error).message === "invalid_cursor") {
        await store.resetInviteScan(team, pending);
        return;
      }
      throw error;
    }
    await store.advanceInviteScan(
      team,
      pending,
      roster.members.filter((person) => eligible(person, team)).map((person) => person.id),
      roster.nextCursor,
    );
    return roster.members;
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

  /**
   * One roster page, split into connected, not invited yet, and invited. "Invited" means included in an
   * invitation round, read so that it never depends on opt-outs (see `Store.invitedAmong`).
   */
  async function members(team: string, token: string, last?: Date, cursor?: string) {
    const roster = await slack.workspaceMembers(token, cursor);
    const connectedUsers = await store.connectedUsers(team);
    const people = roster.members.filter((person) => eligible(person, team)).map((person) => person.id);
    const connected = people.filter((user) => connectedUsers.has(user));
    const pending = people.filter((user) => !connectedUsers.has(user));
    const invited = await store.invitedAmong(team, pending);
    const fresh = pending.filter((user) => !invited.has(user));
    const waiting = pending.filter((user) => invited.has(user));
    const paged = Boolean(cursor || roster.nextCursor);
    const blocks: Block[] = [
      section(
        paged
          ? "*Members* (up to 200 at a time)"
          : pending.length
            ? "*Members*"
            : "*Members*\n:tada: Everyone in this workspace has connected.",
      ),
      ...memberList(`*Connected (${connected.length})*`, connected),
      ...memberList(`*Not invited yet (${fresh.length})*`, fresh),
      ...memberList(`*Invited (${waiting.length})* · ${lastSent(last)}`, waiting),
    ];
    if (fresh.length) {
      const label = paged
        ? "Invite everyone not yet invited"
        : `Invite ${fresh.length} ${fresh.length === 1 ? "person" : "people"}`;
      blocks.push(button(label, "rp_invite_send", { style: "primary" }));
    } else if (pending.length) {
      // Nobody left to invite, so say so where the Invite button would be.
      blocks.push(context(paged ? "Everyone on this page has been invited." : "Everyone has been invited."));
    }
    if (roster.nextCursor)
      blocks.push({
        type: "actions",
        elements: [plainButton("Next members →", "rp_invite_list", { value: roster.nextCursor })],
      });
    return { blocks, fresh: fresh.length, invited: waiting.length };
  }

  /** Admin Configuration: the two invitation settings, then the member review. Only for confirmed admins. */
  async function adminPage(team: string, token: string, cursor?: string, notice?: string): Promise<SlackMessage> {
    const [settings, last, missed] = await Promise.all([
      store.inviteSettings(team),
      store.lastInviteSent(team),
      store.missedReactions(team),
    ]);
    let review: Block[];
    let fresh = 0;
    let invited = 0;
    try {
      ({ blocks: review, fresh, invited } = await members(team, token, last, cursor));
    } catch (error) {
      const code = classifySlackError(error).message;
      // Lost the member-list permission since the admin check: show the read-only page, never the toggles.
      if (code === "missing_scope") return reconnectPage(team);
      if (cursor && code === "invalid_cursor")
        review = [section("This member page expired."), button("Show members again", "rp_invite_list")];
      else {
        // The settings still work; only the list is unavailable, so the page (and any notice) still shows.
        log("warn", "invite_members_unavailable", { error: code });
        review = [
          section(":warning: Couldn't load the member list right now. Try again in a minute."),
          button("Try again", "rp_invite_list"),
        ];
      }
    }
    const blocks: Block[] = [
      ...(notice ? [section(notice)] : []),
      toggle(
        `Weekly reminders for members who haven't connected: *${settings.weekly ? "On" : "Off"}*`,
        settings.weekly ? "Turn off" : "Turn on",
        settings.weekly ? "rp_invite_weekly_off" : "rp_invite_weekly_on",
      ),
      // One status line while reminders are on. No member count: who gets a reminder depends on opt-outs, which admins
      // never see. Reminders only follow a first invitation, so say so while nobody has been invited.
      ...(settings.weekly
        ? [
            context(
              // Rounds start on the first roster page, so only that page can tell that nobody was invited.
              !last && !cursor && !invited && fresh
                ? "Weekly reminders go only to invited members. Nobody has been invited yet."
                : "ReactPing reminds invited members once a week until they connect.",
            ),
          ]
        : []),
      toggle(
        `Invite new members when they join: *${settings.new_members ? "On" : "Off"}*`,
        settings.new_members ? "Turn off" : "Turn on",
        settings.new_members ? "rp_invite_new_off" : "rp_invite_new_on",
      ),
      context("Any workspace admin or owner can change these settings. Invited members can stop reminders anytime."),
      { type: "divider" },
      ...(missed ? [section(missedLine(missed))] : []),
      ...review,
      mainMenuButton(),
    ];
    return page(site, "Admin Configuration", blocks, notice ?? "Admin Configuration");
  }

  /** Starts a round from the first roster page, so members who joined pages already scanned are included. */
  async function invite(team: string, token: string): Promise<string> {
    await store.startInviteScan(team);
    const roster = await scan(team, token, await store.pendingInviteScan(team));
    const totals = await drain(team, token, roster, true);
    // Neither notice depends on opt-outs: opted-out members are never queued for delivery or counted.
    const more = Boolean(await store.pendingInviteScan(team)) || (await store.invitedUsers(team, false)).length > 0;
    if (totals.failed || totals.dm_failed)
      return ":warning: *Some invitations couldn't be sent.* ReactPing tries again in the next daily run.";
    return (
      ":white_check_mark: *Invitations sent to members who haven't opted out.*" +
      (more ? " The rest go out automatically." : "")
    );
  }

  async function safeRole(team: string, user: string, token?: string): Promise<Role> {
    try {
      const bot = token ?? (await store.workspaceBot(team));
      if (!bot) return "member";
      return await role(team, user, bot);
    } catch (error) {
      log("warn", "admin_check_failed", { error: classifySlackError(error).message });
      return "member";
    }
  }

  return {
    /** For menus: Admin Configuration shows for admins, and where the bot can't check, since it leads to Reconnect. */
    role: safeRole,

    /** `/reactping admin` and the menu button: the page, the reconnect page, or nothing for non-admins. */
    async open(team: string, access: Role): Promise<SlackMessage | undefined> {
      const token = await store.workspaceBot(team);
      if (!token) return;
      if (access === "reconnect") return await reconnectPage(team);
      if (access === "admin") return adminPage(team, token);
    },

    /**
     * Admin page buttons. They update the page they are on: the Home tab's modal (`view`), or the message (`response`).
     * Without either, the page is DMed.
     */
    async action(
      team: string,
      user: string,
      action: string,
      value?: unknown,
      on: { response?: string; view?: string } = {},
    ) {
      const token = await store.workspaceBot(team);
      const reply = async (card: SlackMessage) => {
        // A failed update usually means the modal was closed; nothing else is sent.
        if (on.view) {
          if (token)
            await slack.updateView(token, on.view, menuModal(card)).catch((error: unknown) => {
              log("warn", "admin_modal_update_failed", { error: classifySlackError(error).message });
            });
          return;
        }
        if (on.response) return slack.respond(on.response, card, { replaceOriginal: true });
        if (token) return slack.postMessage(token, user, card.text, { blocks: card.blocks });
      };
      if (action === "rp_invite_stop") {
        await store.stopInvites(team, user);
        await reply({ text: "Invite reminders stopped for you in this workspace." });
        return;
      }
      if (!token) return;
      let access: Role;
      try {
        access = await role(team, user, token);
      } catch (error) {
        // A Slack outage or rate limit: say so on the page instead of leaving the click unanswered.
        log("warn", "admin_check_failed", { error: classifySlackError(error).message });
        const text = ":warning: Couldn't check your admin status with Slack. Try again in a minute.";
        return reply(page(site, "Admin Configuration", [section(text), mainMenuButton()], text));
      }
      if (access === "reconnect") return reply(await reconnectPage(team));
      if (access === "member") return reply(mainMenu(site, team, { connected: Boolean(await store.get(team, user)) }));

      if (action === "rp_invite_send") {
        let notice;
        try {
          notice = await invite(team, token);
        } catch (error) {
          if (missingScope(error)) return reply(await reconnectPage(team));
          log("warn", "invite_round_failed", { error: classifySlackError(error).message });
          notice = ":warning: *Couldn't start invitations right now.* Try again in a minute.";
        }
        return reply(await adminPage(team, token, undefined, notice));
      }
      for (const field of ["weekly", "new_members"] as const) {
        const prefix = field === "weekly" ? "rp_invite_weekly_" : "rp_invite_new_";
        // Each button sets the value it names, so a click on an older copy of the page still does what it says.
        if (action === prefix + "on" || action === prefix + "off") {
          await store.setInvites(team, field, action.endsWith("_on"));
          return reply(await adminPage(team, token, undefined, ":white_check_mark: *Saved.*"));
        }
      }
      if (action === "rp_invite_list") {
        if (value !== undefined && (typeof value !== "string" || value.length > 2000)) return;
        return reply(await adminPage(team, token, value));
      }
      // rp_invite_manage, and the retired rp_invite_all and rp_invite_confirm buttons still on older messages,
      // open the page; none of them sends invitations without the review.
      return reply(await adminPage(team, token));
    },

    async joined(team: string, user: string) {
      const settings = await store.inviteSettings(team);
      if (!settings.new_members) return;
      const token = await store.workspaceBot(team);
      if (!token) return;
      const person = await slack.workspaceMember(token, user);
      if (eligible(person, team)) await send(team, token, user, false, true);
    },

    async daily() {
      /** `scanned` counts roster pages fetched. */
      const totals = { workspaces: 0, scanned: 0, ...counts() };
      await Promise.all(
        (await store.teams()).map(async (team) => {
          totals.workspaces++;
          // The scan this run works on, so a missing permission cancels only it, never one an admin started since.
          let running: InviteScan | undefined;
          let token: string | undefined;
          try {
            token = await store.workspaceBot(team);
            if (!token) return;
            running = await store.pendingInviteScan(team);
            const roster = await scan(team, token, running);
            if (roster) totals.scanned++;
            const result = await drain(team, token, roster);
            totals.sent += result.sent;
            totals.failed += result.failed;
            totals.skipped += result.skipped;
            totals.dm_failed += result.dm_failed;
          } catch (error) {
            const failure = classifySlackError(error);
            if (failure.message === "missing_scope") {
              // A reconnect during the run that changed the token may have fixed the permission: let it continue.
              if (running && (await store.workspaceBot(team)) === token) await store.cancelInviteScan(team, running);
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
