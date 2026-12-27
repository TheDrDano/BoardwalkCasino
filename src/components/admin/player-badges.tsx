import { Badge } from "@/components/ui";
import type { User } from "@/db/schema";

export const isMuted = (player: Pick<User, "mutedUntil">) =>
  player.mutedUntil !== null && player.mutedUntil > new Date();

export function PlayerBadges({ player }: { player: User }) {
  return (
    <span className="inline-flex flex-wrap gap-1">
      {player.role !== "player" ? <Badge tone="sea">{player.role}</Badge> : null}
      {player.banned ? <Badge tone="berry">banned</Badge> : null}
      {isMuted(player) ? <Badge tone="coral">muted</Badge> : null}
      {player.tableBanned ? <Badge tone="coral">no live tables</Badge> : null}
      {player.browserBanned ? <Badge tone="coral">no browser</Badge> : null}
    </span>
  );
}
