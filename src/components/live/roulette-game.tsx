"use client";

import Link from "next/link";
import { useRef, useState } from "react";

import { Icon } from "@/components/icons";
import { JoinNotice, TimeBar, useCountdown, useUnlocked } from "@/components/live/live-ui";
import { TableChat } from "@/components/live/table-chat";
import { Fit, type Size } from "@/components/play/fit";
import { PhoneBar } from "@/components/play/phone-bar";
import { RouletteFelt, type Spot } from "@/components/play/roulette-felt";
import { RouletteWheel, type Spin } from "@/components/play/roulette-wheel";
import { useChannel, useRealtime, useWaitingText, type Message } from "@/components/realtime-provider";
import { Avatar, Badge, Button, Chips, Panel, StakeInput } from "@/components/ui";
import { addChip, liftChip } from "@/lib/layout-bets";
import { cn } from "@/lib/utils";
import { parseChips } from "@shared/chips.mjs";
import { settleSpin, totalStaked, type RouletteBet } from "@shared/roulette.mjs";

/**
 * Live Roulette: one wheel, everyone's chips on the same felt.
 *
 * The server decides the number and sends it when the ball is released, with how long the spin
 * takes. Every screen rolls its own ball, and they all land on that number at the same moment.
 */

const BETTING_SECONDS = 20;
/** For other people's chips. Yours are yellow, and red would disappear on a red number. */
const CHIP_COLORS = [
  "oklch(0.58 0.15 240)",
  "oklch(0.56 0.2 310)",
  "oklch(0.62 0.15 150)",
  "oklch(0.64 0.17 50)",
  "oklch(0.6 0.2 350)",
  "oklch(0.6 0.1 195)",
  "oklch(0.5 0.17 280)",
  "oklch(0.55 0.09 100)",
];

const SIZES: Size[] = [{ width: 760, height: 640, wide: true }];

type Player = {
  userId: string;
  username: string;
  avatarHue: number;
  avatarKey: string | null;
  total: number;
  betCount: number;
  /** Not there while the home server still runs an older version. */
  bets?: RouletteBet[];
};
type Past = { roundId: string; pocket: number; color: "green" | "red" | "black" };

export function LiveRouletteGame({
  signedIn,
  minBet,
  maxBet,
}: {
  signedIn: boolean;
  minBet: number;
  maxBet: number;
}) {
  const { send, balance, me } = useRealtime();
  const waiting = useWaitingText();
  const unlocked = useUnlocked("liveRounds");

  const [phase, setPhase] = useState<"loading" | "betting" | "spinning" | "result">("loading");
  const [clock, setClock] = useState<{ endsIn: number; stamp: string }>({ endsIn: 0, stamp: "" });
  const [spin, setSpin] = useState<Spin | null>(null);
  const [players, setPlayers] = useState<Player[]>([]);
  const [history, setHistory] = useState<Past[]>([]);
  /** Paid for, and riding on this spin. */
  const [confirmed, setConfirmed] = useState<RouletteBet[]>([]);
  /** On the layout, but not paid for yet. */
  const [pending, setPending] = useState<RouletteBet[]>([]);
  const [last, setLast] = useState<RouletteBet[]>([]);
  const [stakeText, setStakeText] = useState("100");
  const [notice, setNotice] = useState<string | null>(null);
  const [sending, setSending] = useState(false);
  const noticeTimer = useRef<ReturnType<typeof setTimeout>>(undefined);

  const tell = (text: string) => {
    setNotice(text);
    clearTimeout(noticeTimer.current);
    noticeTimer.current = setTimeout(() => setNotice(null), 5_000);
  };

  useChannel("roulette", (message: Message) => {
    switch (message.t) {
      case "roulette:state": {
        const next = message.phase as "betting" | "spinning" | "result";
        const roundId = String(message.roundId);
        const endsIn = (message.endsIn as number) ?? 0;
        setPhase(next);
        setClock({ endsIn, stamp: `${roundId}:${next}` });
        setPlayers((message.players as Player[]) ?? []);
        setHistory((message.history as Past[]) ?? []);
        if (next === "betting") {
          // A new round. Your own chips only come along when you (re)connect.
          setConfirmed((message.myBets as RouletteBet[]) ?? []);
          setSending(false);
        } else if (message.pocket != null) {
          setConfirmed((message.myBets as RouletteBet[]) ?? []);
          setSpin({
            id: roundId,
            pocket: message.pocket as number,
            durationMs: next === "spinning" ? endsIn : 0,
          });
        }
        break;
      }

      case "roulette:spin":
        setPhase("spinning");
        setSpin({
          id: String(message.roundId),
          pocket: message.pocket as number,
          durationMs: message.durationMs as number,
        });
        // Chips that were never confirmed aren't in this spin. Keep them for the next one.
        setSending(false);
        break;

      case "roulette:result":
        setPhase("result");
        setHistory((message.history as Past[]) ?? []);
        break;

      case "roulette:accepted":
        setConfirmed((message.bets as RouletteBet[]) ?? []);
        setLast((message.bets as RouletteBet[]) ?? []);
        setPending([]);
        setSending(false);
        break;

      case "roulette:players":
        setPlayers((message.players as Player[]) ?? []);
        break;

      case "roulette:refused":
        tell(String(message.message));
        setSending(false);
        break;
    }
  });

  const seconds = useCountdown(phase === "betting" ? clock.endsIn : null, clock.stamp);
  const unit = parseChips(stakeText) ?? 0;
  const canBet = signedIn && unlocked && phase === "betting" && !sending;
  const pendingTotal = totalStaked(pending);
  const confirmedTotal = totalStaked(confirmed);
  const cantConfirm = !canBet || pending.length === 0 || pendingTotal > balance;
  const confirm = () => {
    setSending(true);
    send({ t: "roulette:bet", bets: pending });
  };
  const undo = () => setPending(liftChip(pending, pending[pending.length - 1], unit));
  const pocket = phase === "result" ? (spin?.pocket ?? null) : null;
  /** In the order they came to the table, so no two people next to each other look the same. */
  const colorOf = (player: Player) =>
    player.userId === me?.id ? "var(--color-sunshine)" : CHIP_COLORS[players.indexOf(player) % CHIP_COLORS.length];
  const others = players.filter((player) => player.userId !== me?.id).map((player) => ({ ...player, color: colorOf(player), bets: player.bets ?? [] }));
  const outcome = pocket !== null && confirmedTotal > 0 ? settleSpin(confirmed, pocket) : null;

  return (
    <div className="mx-auto max-w-[1800px] px-3 py-4 sm:px-5">
      <div className="mb-4 flex flex-wrap items-center gap-3">
        <Link href="/live" className="inline-flex items-center gap-1 text-sm font-bold text-ink-faint hover:text-ink">
          <Icon name="arrowLeft" size={15} /> Live tables
        </Link>
        <Icon name="wheel" size={26} className="text-coral" />
        <h1 className="text-xl font-black text-ink">Live Roulette</h1>
        <Badge tone="berry">Live</Badge>
        <Badge tone="sea">2.7% edge</Badge>
      </div>

      <JoinNotice feature="liveRounds" what="Live Roulette" />

      <div className="grid grid-cols-1 gap-4 lg:grid-cols-[320px_minmax(0,1fr)]">
        <Panel className="h-fit space-y-4 lg:sticky lg:top-[4.5rem]">
          <div className="space-y-2 text-center">
            <p className="text-sm font-black text-ink">
              {phase === "loading"
                ? waiting
                : phase === "betting"
                  ? `Bets close in ${Math.ceil(seconds)}s`
                  : phase === "spinning"
                    ? "No more bets"
                    : `Number ${spin?.pocket}`}
            </p>
            <TimeBar seconds={phase === "betting" ? seconds : 0} of={BETTING_SECONDS} />
          </div>

          <StakeInput
            value={stakeText}
            onChange={setStakeText}
            balance={balance}
            min={minBet}
            max={maxBet}
            disabled={!canBet}
            label="Chip size"
          />

          <Button
            variant="bet"
            className="w-full py-3.5"
            disabled={cantConfirm}
            onClick={confirm}
          >
            {pending.length === 0 && confirmedTotal > 0 ? "You're in" : "Confirm bets"}
            {pendingTotal > 0 ? <Chips credits={pendingTotal} /> : null}
          </Button>

          <div className="grid grid-cols-3 gap-2">
            <Button
              variant="ghost"
              className="px-2 py-2 text-xs"
              disabled={!canBet || pending.length === 0}
              onClick={undo}
            >
              Undo
            </Button>
            <Button
              variant="ghost"
              className="px-2 py-2 text-xs"
              disabled={!canBet || pending.length === 0}
              onClick={() => setPending([])}
            >
              Clear
            </Button>
            <Button
              variant="ghost"
              className="px-2 py-2 text-xs"
              disabled={!canBet || last.length === 0 || pending.length > 0 || confirmedTotal > 0}
              onClick={() => setPending(last)}
            >
              Same again
            </Button>
          </div>

          {pendingTotal > balance ? (
            <p className="text-xs font-bold text-berry">That&apos;s more than your balance.</p>
          ) : null}
          {notice ? (
            <p role="alert" className="rounded-lg border border-berry/40 bg-berry/10 px-3 py-2 text-xs font-bold text-berry">
              {notice}
            </p>
          ) : null}

          {/* Always as tall, so the wheel below it on a phone stays where it is. */}
          <div className="grid min-h-12 items-center">
            {outcome ? (
              <div
                className={cn(
                  "animate-pop rounded-xl border p-3 text-center text-sm font-black",
                  outcome.totalReturn > outcome.totalStake
                    ? "border-grass/40 bg-grass/10 text-grass"
                    : "border-line bg-mist text-ink-soft",
                )}
              >
                {outcome.totalReturn > 0 ? (
                  <>
                    Paid <Chips credits={outcome.totalReturn} /> on a bet of{" "}
                    <Chips credits={outcome.totalStake} />
                  </>
                ) : (
                  "No win this time"
                )}
              </div>
            ) : confirmedTotal > 0 ? (
              <p className="text-center text-sm font-bold text-ink">
                Riding on this spin: <Chips credits={confirmedTotal} />
              </p>
            ) : (
              <p className="text-center text-xs text-ink-faint">
                Confirmed chips are paid straight away and stay down until the ball lands.
              </p>
            )}
          </div>
        </Panel>

        <div className="min-w-0 space-y-4">
          <Panel className="flex flex-col p-4 sm:p-5 lg:min-h-[max(520px,calc(100dvh-8.5rem))]">
            <Fit sizes={SIZES}>
              <div className="flex flex-col gap-4">
                <div className="flex flex-col items-center gap-4 group-data-wide/fit:mx-auto group-data-wide/fit:w-[730px] group-data-wide/fit:flex-row group-data-wide/fit:gap-10">
                  <RouletteWheel
                    spin={spin}
                    className="w-[min(100%,330px)]"
                    idleLabel={phase === "loading" ? waiting : "Next spin starts soon"}
                  />
                  {history.length > 0 ? (
                    <div className="flex-1">
                      <p className="mb-2 text-center text-xs font-bold text-ink-soft">
                        Last numbers
                      </p>
                      <div className="flex flex-wrap justify-center gap-1.5" aria-label="Last numbers, newest first">
                        {history.slice(0, 18).map((round) => (
                          <span
                            key={round.roundId}
                            className={cn(
                              "tnum min-w-9 rounded-md px-1.5 py-1.5 text-center text-sm font-black text-white",
                              { green: "bg-table-green", red: "bg-table-red", black: "bg-table-black" }[round.color],
                            )}
                          >
                            {round.pocket}
                          </span>
                        ))}
                      </div>
                    </div>
                  ) : null}
                </div>

                <RouletteFelt
                  bets={confirmed}
                  pending={pending}
                  others={others}
                  winner={pocket}
                  disabled={!canBet}
                  onAdd={(spot: Spot) => setPending(addChip(pending, spot, unit))}
                  onRemove={(spot: Spot) => setPending(liftChip(pending, spot, unit))}
                />
              </div>
            </Fit>
          </Panel>

          <Panel className="p-0">
            <h2 className="border-b border-line/60 px-4 py-2.5 text-xs font-black text-ink-soft">
              In this spin · {players.length}
            </h2>
            <div className="max-h-52 overflow-y-auto">
              {players.length === 0 ? (
                <p className="py-6 text-center text-xs text-ink-faint">Nobody has bet yet.</p>
              ) : (
                players.map((player) => (
                  <div
                    key={player.userId}
                    className={cn(
                      "flex items-center gap-2.5 border-b border-line/30 px-4 py-2 last:border-0",
                      player.userId === me?.id && "bg-sea/5",
                    )}
                  >
                    <span
                      className="h-3.5 w-3.5 shrink-0 rounded-full"
                      style={{ background: colorOf(player) }}
                      title="The colour of their chips"
                    />
                    <Avatar name={player.username} hue={player.avatarHue} avatarKey={player.avatarKey} size={24} />
                    <span className="min-w-0 flex-1 truncate text-xs font-bold text-ink-soft">
                      {player.username}
                    </span>
                    <span className="text-[11px] text-ink-faint">
                      {player.betCount} {player.betCount === 1 ? "spot" : "spots"}
                    </span>
                    <Chips credits={player.total} compact className="text-xs text-ink" />
                    {pocket !== null && player.bets ? <Won bets={player.bets} pocket={pocket} /> : null}
                  </div>
                ))
              )}
            </div>
          </Panel>

          <TableChat room="roulette" signedIn={signedIn} label="Table chat" />
        </div>
      </div>

      {canBet && pending.length > 0 ? (
        <PhoneBar>
          <Button variant="ghost" className="px-4 py-2 text-xs" onClick={undo}>
            Undo
          </Button>
          <Button variant="bet" className="flex-1 py-3" disabled={cantConfirm} onClick={confirm}>
            Confirm <Chips credits={pendingTotal} />
            <span className="tnum opacity-80">{Math.ceil(seconds)}s</span>
          </Button>
        </PhoneBar>
      ) : null}
    </div>
  );
}

/** What they won with this spin, once the ball lies still. */
function Won({ bets, pocket }: { bets: RouletteBet[]; pocket: number }) {
  const { totalReturn } = settleSpin(bets, pocket);
  return (
    <span className="w-20 text-right">
      {totalReturn > 0 ? (
        <Chips credits={totalReturn} showSign compact className="text-xs text-grass-deep" />
      ) : (
        <span className="text-xs text-ink-faint">nothing</span>
      )}
    </span>
  );
}
