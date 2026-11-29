import type { Stats } from "../db.ts";

export function UsageStats({ stats }: { stats: Stats | null }) {
  if (!stats) return <p className="stats">Usage statistics are temporarily unavailable.</p>;
  const number = (n: number) => n.toLocaleString("en-US");
  return (
    <div className="stats">
      <p>
        <strong>{number(stats.users)}</strong> connected {stats.users === 1 ? "user" : "users"} &middot;{" "}
        <strong>{number(stats.workspaces)}</strong> {stats.workspaces === 1 ? "workspace" : "workspaces"} &middot;{" "}
        <strong>{number(stats.notifications)}</strong> reaction {stats.notifications === 1 ? "DM" : "DMs"} sent
      </p>
      <p className="stats-note">Users are counted per workspace.</p>
    </div>
  );
}
