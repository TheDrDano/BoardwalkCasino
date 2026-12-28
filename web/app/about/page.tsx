import type { Metadata } from "next";
import Link from "next/link";
import type { ReactNode } from "react";

import { Icon, type IconName } from "@/components/icons";
import { linkButton } from "@/components/link-button";
import { Page, PageHero } from "@/components/page";
import { Panel } from "@/components/ui";
import { GAMES } from "@/lib/games";

export const metadata: Metadata = {
  title: "About",
  description: "What Boardwalk Casino is, and what it isn't.",
};

function Part({ icon, title, children }: { icon: IconName; title: string; children: ReactNode }) {
  return (
    <Panel className="space-y-3 p-6 text-sm leading-relaxed text-ink-soft">
      <Icon name={icon} size={30} className="text-coral" />
      <h2 className="text-xl font-black text-ink">{title}</h2>
      {children}
    </Panel>
  );
}

export default function AboutPage() {
  return (
    <Page>
      <PageHero title="About Boardwalk" lead="A casino where nothing costs money, and nothing pays out money." />
      <div className="grid gap-5 md:grid-cols-2">
        <Part icon="coin" title="The tokens are free">
          <p>
            You get 5,000 when you sign up and 1,000 a day if you run low. They can&apos;t be bought, sold
            or exchanged for anything, and there are <strong className="text-ink">no payments of any kind</strong> on
            this site.
          </p>
        </Part>
        <Part icon="dice" title="The games are real">
          <p>
            {GAMES.length} games, {GAMES.filter((game) => game.kind === "live").length} of them live against
            other players, with the real rules and the real payouts. The house edge is on every game before you
            play it, and each one was played hundreds of thousands of times to check it.
          </p>
        </Part>
        <Part icon="question" title="Why build it">
          <p>
            Because the interesting parts of a casino are the ones you normally can&apos;t see: the drawing
            rules that make baccarat a coin flip with a 1.06% tax, why blackjack pays 3:2 and what changes at
            6:5, how a side pot is worked out, and why a slot machine uses reel strips.
          </p>
        </Part>
        <Part icon="shield" title="If real gambling is a problem for you">
          <p>
            Playing for free can still feed the habit, and free chips are how a lot of real gambling apps get
            people started. If that&apos;s you, this is a good thing to skip.
          </p>
          <p>
            In the US, call <strong className="text-ink">1-800-GAMBLER</strong> or visit{" "}
            <a
              href="https://www.ncpgambling.org/help-treatment/"
              className="font-bold text-sea-deep underline"
              rel="noopener noreferrer"
              target="_blank"
            >
              ncpgambling.org
            </a>
            .
          </p>
        </Part>
      </div>
      <Link href="/games" className={linkButton.primary}>
        See the games
      </Link>
    </Page>
  );
}
