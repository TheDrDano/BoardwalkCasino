import type { Metadata } from "next";
import Link from "next/link";

import { Panel } from "@/components/ui";
import { GAMES } from "@/lib/games";

export const metadata: Metadata = {
  title: "About",
  description: "What BIG Studio is, and what it deliberately is not.",
};

export default function AboutPage() {
  return (
    <div className="mx-auto max-w-3xl px-3 py-8 sm:px-5">
      <h1 className="sign-text mb-2 text-3xl font-black text-coral">About BIG Studio</h1>

      <Panel className="mb-4 space-y-3 text-sm leading-relaxed text-ink-soft">
        <p>
          BIG Studio is a <strong className="text-ink">play-money casino simulation</strong>. It
          has {GAMES.length} games, four of them live multiplayer, and every one of them is a
          faithful implementation of the real thing — correct rules, correct payouts, and a house
          edge that is stated on the tile before you play.
        </p>
        <p>
          The chips are free. You get 5,000 at signup and 1,000 a day if you run low. They cannot
          be bought, sold, transferred out, or exchanged for anything. There is{" "}
          <strong className="text-ink">no payment processing anywhere in this product</strong> —
          not disabled, not behind a flag: it was never built.
        </p>
      </Panel>

      <Panel className="mb-4 space-y-3 text-sm leading-relaxed text-ink-soft">
        <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">Why build it</h2>
        <p>
          Because the interesting parts of a casino are all the parts you cannot normally see: the
          exact drawing rules that make baccarat a coin flip with a 1.06% tax, the reason blackjack
          pays 3:2 and what changes when it pays 6:5, how a side pot is actually computed, why a
          slot uses reel strips instead of picking symbols at random.
        </p>
        <p>
          Implementing them honestly, with the edge printed on every tile, is a better explanation
          than any article. Every payout table in here has been simulated over hundreds of
          thousands of rounds to confirm it returns what it claims to.
        </p>
      </Panel>

      <Panel className="mb-4 space-y-3 text-sm leading-relaxed text-ink-soft">
        <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">
          If real gambling is a problem for you
        </h2>
        <p>
          Simulated gambling can still feed the habit, and free chips are exactly how a lot of real
          apps get people started. If that is a live issue for you, this is a reasonable thing to
          skip.
        </p>
        <p className="text-ink-faint">
          In the US:{" "}
          <span className="font-bold text-ink">1-800-GAMBLER</span> or{" "}
          <a
            href="https://www.ncpgambling.org/help-treatment/"
            className="font-bold text-sea hover:underline"
            rel="noopener noreferrer"
            target="_blank"
          >
            ncpgambling.org
          </a>
          .
        </p>
      </Panel>

      <Panel className="space-y-2 text-sm text-ink-soft">
        <h2 className="text-sm font-black uppercase tracking-wider text-ink-faint">Built with</h2>
        <p className="text-xs leading-relaxed">
          Next.js and Postgres for the site, a separate plain-Node WebSocket service for the four
          live games, Caddy behind a Cloudflare Tunnel for the edge. It runs on the same host as
          the rest of the BIG Studio estate.
        </p>
      </Panel>
    </div>
  );
}
