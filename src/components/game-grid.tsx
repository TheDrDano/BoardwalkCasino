import Link from "next/link";

import { ArtDefs } from "@/components/play/art";
import { GamePicture } from "@/components/play/pictures";
import { gameHref, maxWinLabel, type GameMeta } from "@/lib/games";
import { cn } from "@/lib/utils";

/**
 * The lobby tiles.
 *
 * A disabled game is rendered as a dead tile rather than removed from the grid.
 * Vanishing tiles make the lobby look broken and give a returning player no
 * explanation for where their game went — and the endpoint refuses the bet
 * either way (see `assertStake` in src/server/play.ts), so this is presentation
 * rather than enforcement.
 */
export function GameGrid({
  games,
  disabled = [],
  large,
}: {
  games: GameMeta[];
  disabled?: string[];
  /** Fewer in a row, for a page that's only about these. */
  large?: boolean;
}) {
  const off = new Set(disabled);

  return (
    <div
      className={cn(
        "grid grid-cols-2 gap-3 sm:gap-4",
        large || games.length % 4 === 0 ? "lg:grid-cols-4" : "sm:grid-cols-3 xl:grid-cols-6",
      )}
    >
      <ArtDefs />
      {games.map((game) => {
        const isOff = off.has(game.key);

        const tile = (
          <div
            className={cn(
              "group relative flex h-full flex-col overflow-hidden rounded-card border-2 border-line bg-paper transition-all",
              isOff
                ? "opacity-45 saturate-0"
                : "hover:-translate-y-1 hover:border-line-strong hover:shadow-xl hover:shadow-black/25",
            )}
          >
            <GamePicture game={game.key} className={large ? "h-28 sm:h-40" : undefined} />
            {game.kind === "live" ? (
              <span className="absolute right-2 top-2 inline-flex items-center gap-1 rounded-md bg-berry px-2 py-0.5 text-[11px] font-black text-white shadow">
                <span className="h-1 w-1 animate-pulse-glow rounded-full bg-white" />
                Live
              </span>
            ) : null}

            <div className="flex flex-1 flex-col p-3.5">
              <h3 className="text-base font-black leading-tight text-ink">{game.name}</h3>
              <p className="mt-1 flex-1 text-xs leading-snug text-ink-soft">{game.tagline}</p>

              <div className="mt-3 flex flex-wrap items-center justify-between gap-x-2 border-t border-line/60 pt-2 text-[11px] font-bold">
                <span className="text-ink-faint">{game.edgeLabel}</span>
                <span className="text-sunshine-deep">{maxWinLabel(game)}</span>
              </div>

              {isOff ? (
                <p className="mt-2 text-center text-xs font-black text-berry-deep">
                  Closed
                </p>
              ) : null}
            </div>
          </div>
        );

        return isOff ? (
          <div key={game.key} aria-disabled className="cursor-not-allowed">
            {tile}
          </div>
        ) : (
          <Link key={game.key} href={gameHref(game)} className="block">
            {tile}
          </Link>
        );
      })}
    </div>
  );
}
