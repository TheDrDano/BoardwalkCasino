"use client";

import { LiveBlackjackGame } from "@/components/live/blackjack-game";
import { CrashGame } from "@/components/live/crash-game";
import { HoldemGame } from "@/components/live/holdem-game";
import { LiveRouletteGame } from "@/components/live/roulette-game";
import type { GameSetup } from "@/components/play/play-game";
import { useSession } from "@/components/session";
import { Loading } from "@/components/ui";
import { useApi } from "@/lib/use-api";

/** Crash and roulette have one table each, with limits the operator can change. */
export function LiveRound({ game }: { game: "crash" | "live-roulette" }) {
  const { user, status } = useSession();
  const { data, error } = useApi<GameSetup>(`/api/games/${game}`);
  if (!data || status === "loading") return <Loading error={error} />;

  const { minBet, maxBet, enabled } = data.config;
  return game === "crash" ? (
    <CrashGame signedIn={Boolean(user)} minBet={minBet} maxBet={maxBet} enabled={enabled} />
  ) : (
    <LiveRouletteGame signedIn={Boolean(user)} minBet={minBet} maxBet={maxBet} />
  );
}

/** Poker and blackjack get their tables and limits over the live connection. */
export function LiveTables({ game }: { game: "holdem" | "live-blackjack" }) {
  const { user, status } = useSession();
  if (status === "loading") return <Loading />;
  return game === "holdem" ? (
    <HoldemGame signedIn={Boolean(user)} />
  ) : (
    <LiveBlackjackGame signedIn={Boolean(user)} />
  );
}
