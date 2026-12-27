import Link from "next/link";

import { Icon } from "@/components/icons";

import { gameHref, type GameMeta } from "@/lib/games";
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
export function GameGrid({ games, disabled = [] }: { games: GameMeta[]; disabled?: string[] }) {
  const off = new Set(disabled);

  return (
    <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 lg:grid-cols-4 xl:grid-cols-5">
      {games.map((game) => {
        const isOff = off.has(game.key);

        const tile = (
          <div
            className={cn(
              "group relative h-full overflow-hidden rounded-card border border-line bg-paper p-4",
              "transition-all",
              isOff
                ? "opacity-45 saturate-0"
                : "hover:-translate-y-0.5 hover:border-line-strong hover:shadow-xl hover:shadow-black/40",
            )}
          >
            <div
              className="pointer-events-none absolute -right-8 -top-8 h-28 w-28 rounded-full opacity-25 blur-2xl transition-opacity group-hover:opacity-45"
              style={{
                background: `radial-gradient(circle, ${game.gradient[0]}, transparent 70%)`,
              }}
            />

            <div className="relative flex h-full flex-col">
              <div className="mb-3 flex items-start justify-between">
                <span
                  className="flex h-11 w-11 items-center justify-center rounded-xl text-2xl"
                  style={{
                    background: `linear-gradient(140deg, ${game.gradient[0]}33, ${game.gradient[1]}22)`,
                    border: `1px solid ${game.gradient[0]}44`,
                  }}
                >
                  <Icon name={game.icon} size={24} />

                </span>

                {game.kind === "live" ? (
                  <span className="inline-flex items-center gap-1 rounded-md border border-berry/40 bg-berry/12 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wide text-berry">
                    <span className="h-1 w-1 animate-pulse-glow rounded-full bg-berry" />
                    Live
                  </span>
                ) : null}
              </div>

              <h3 className="text-base font-black leading-tight text-ink">{game.name}</h3>
              <p className="mt-1 flex-1 text-xs leading-snug text-ink-faint">{game.tagline}</p>

              <div className="mt-3 flex items-center justify-between border-t border-line/60 pt-2 text-[10px] font-bold uppercase tracking-wide">
                <span className="text-ink-faint">{game.edgeLabel}</span>
                <span className="text-sunshine-deep">up to {game.maxWin}</span>
              </div>

              {isOff ? (
                <p className="mt-2 text-center text-[10px] font-black uppercase tracking-wider text-berry">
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
