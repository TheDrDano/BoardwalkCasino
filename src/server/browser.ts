import "server-only";

import { createHash, randomBytes } from "node:crypto";
import { freemem } from "node:os";

import { and, eq, gt, inArray, isNotNull, isNull, lte, or, sql } from "drizzle-orm";

import { db } from "@/db";
import { browserSessions } from "@/db/schema";
import { requireUser } from "@/server/auth";
import { BROWSERS_PAUSED, getFlag } from "@/server/settings";
import { debit, InsufficientFunds } from "@/server/wallet";
import {
  minutesAffordable,
  MINIMUM_MINUTES,
  newKey,
  newSlot,
  SESSION_TTL_MS,
  TOKENS_PER_MINUTE,
} from "@shared/browser-policy.mjs";

/**
 * Issuing browser sessions.
 *
 * Any free container will do. It empties itself between two players, and loads the browser of the
 * one who rents it now: see app/api/browser/agent. So here a session only has to be given to a
 * container, or ended.
 *
 * The URL is `/u/<slot>/<key>/`. Only a hash of the key is stored: the plain key is returned
 * exactly once, at the moment it is issued, and cannot be recovered afterwards.
 */

/** What must be free before another browser starts: about what one uses, and some to spare. */
const MEMORY_TO_SPARE = 1.5 * 1024 ** 3;

/** What Docker calls a browser's container: "boardwalkcasino-casino-browser-7". */
const MEMBER = /^[a-z0-9][a-z0-9_.-]{0,80}$/i;

/**
 * The router, which is the only thing that can see the browsers.
 *
 * casino-browser-net is deliberately not a network this app is on, so it cannot
 * probe a member itself and must not be given the chance to. The router sits on
 * both sides and answers /_members. Same shared secret as every other call
 * between the two, in the other direction.
 */
const ROUTER_URL = process.env.BROWSER_ROUTER_URL ?? "http://casino-browser-proxy:8080";
const ROUTER_TOKEN = process.env.CASINO_BROWSER_TOKEN ?? "";

/**
 * The browsers that answered a moment ago, or null when the router couldn't be asked.
 *
 * Never a list from a setting. That only says what should be running, and players were once
 * charged for browsers that weren't.
 */
async function reachableMembers(): Promise<string[] | null> {
  if (!ROUTER_TOKEN) return null;

  try {
    const response = await fetch(`${ROUTER_URL}/_members`, {
      headers: { "x-browser-token": ROUTER_TOKEN },
      cache: "no-store",
      signal: AbortSignal.timeout(5_000),
    });

    if (!response.ok) return null;

    const payload: unknown = await response.json();
    const live = (payload as { live?: unknown })?.live;
    if (!Array.isArray(live)) return null;

    return live.filter((name): name is string => typeof name === "string" && MEMBER.test(name));
  } catch (error) {
    console.error("[browser] could not reach the router:", (error as Error).message);
    return null;
  }
}

export type BrowserState = {
  error?: string;
  /** The full path, returned ONCE. Never stored, never recoverable. */
  url?: string;
  expiresAt?: string;
  /** Balance after the opening charge, so the header can be nudged. */
  balance?: number;
};

const liveWhere = () =>
  and(isNull(browserSessions.revokedAt), gt(browserSessions.expiresAt, sql`now()`));

/**
 * How long a container may take to save and empty itself after a session. Until it says it's done
 * nobody else gets it. If it never does, it's broken, and the router won't list it for long.
 */
const LETTING_GO_MS = 90_000;
const lettingGo = () =>
  and(
    isNull(browserSessions.settledAt),
    or(isNotNull(browserSessions.revokedAt), lte(browserSessions.expiresAt, sql`now()`)),
    sql`least(coalesce(${browserSessions.revokedAt}, ${browserSessions.expiresAt}), ${browserSessions.expiresAt}) > now() - ${LETTING_GO_MS} * interval '1 millisecond'`,
  );

/** Asks again every half second, until it's so or time is up. */
async function until(so: () => Promise<boolean>, ms: number) {
  const end = Date.now() + ms;
  while (!(await so())) {
    if (Date.now() > end) return false;
    await new Promise((resolve) => setTimeout(resolve, 500));
  }
  return true;
}

/** Nothing of this player is still being saved. */
const isSaved = (userId: string, running?: string[]) => async () => {
  const [busy] = await db
    .select({ id: browserSessions.id })
    .from(browserSessions)
    .where(
      and(
        eq(browserSessions.userId, userId),
        lettingGo(),
        running ? inArray(browserSessions.poolMember, running) : undefined,
      ),
    )
    .limit(1);
  return !busy;
};

type Tx = Parameters<Parameters<typeof db.transaction>[0]>[0];

/** Two people who press the button at the same moment must not get the same browser. */
const lockBrowsers = (tx: Tx) => tx.execute(sql`select pg_advisory_xact_lock(724_301)`);

export async function openBrowser(): Promise<BrowserState> {
  const user = await requireUser();

  // The operator switch. Checked FIRST, before anything is charged or claimed.
  if (await getFlag(BROWSERS_PAUSED)) {
    return { error: "Browsers are switched off right now. Try again later." };
  }

  // Barred from the browsers specifically. The rest of the site still works —
  // that is the whole reason this is separate from a site ban.
  if (user.browserBanned) {
    return { error: user.browserBanReason ?? "You are barred from the browsers." };
  }

  // Failing here when the router doesn't answer is on purpose. It's the only way to a browser's
  // screen, so a session made now would be a link that can't work, and it costs tokens.
  const running = await reachableMembers();
  if (!running || running.length === 0) {
    return {
      error: "The browsers aren't running right now. Nothing was charged. Try again in a few minutes.",
    };
  }

  // There's no maximum number of browsers, so this is the limit. Running out of memory would take
  // the database down with it, and everybody's game.
  if (freemem() < MEMORY_TO_SPARE) {
    console.warn("[browser] refused: not enough free memory");
    return { error: "The server is too busy for another browser. Nothing was charged. Try again later." };
  }

  const key = newKey((size) => randomBytes(size));
  const keyHash = createHash("sha256").update(key).digest("hex");

  // They have one open and lost the link. The new link goes to the same browser, just as they left
  // it, and the old one stops working.
  const [open] = await db
    .update(browserSessions)
    .set({ keyHash, lastSeenAt: new Date(), lastActiveAt: new Date() })
    .where(and(eq(browserSessions.userId, user.id), liveWhere(), inArray(browserSessions.poolMember, running)))
    .returning({ slot: browserSessions.slot, expiresAt: browserSessions.expiresAt });
  if (open) return { url: `/u/${open.slot}/${key}/`, expiresAt: open.expiresAt.toISOString() };

  // Otherwise they'd get their browser from before the last visit.
  if (!(await until(isSaved(user.id, running), 15_000))) {
    return { error: "Your last browser is still being saved. Nothing was charged. Try again in a minute." };
  }

  const upfront = MINIMUM_MINUTES * TOKENS_PER_MINUTE;
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);

  try {
    const made = await db.transaction(async (tx): Promise<BrowserState & { id?: string }> => {
      await lockBrowsers(tx);

      // One browser per person. If there's still one here, its container is gone.
      await tx
        .update(browserSessions)
        .set({ revokedAt: new Date() })
        .where(and(eq(browserSessions.userId, user.id), liveWhere()));

      const taken = await tx
        .selectDistinct({ member: browserSessions.poolMember })
        .from(browserSessions)
        .where(or(liveWhere(), lettingGo()));
      const busy = new Set(taken.map((row) => row.member));
      const member = running.find((name) => !busy.has(name));
      if (!member) {
        return {
          error: "Every browser is in use. One comes free as soon as somebody closes theirs.",
        };
      }

      // The first minute is paid before the session exists. Otherwise someone with five tokens
      // gets a link that dies ten seconds later, which looks broken instead of broke.
      const balance = await debit(tx, user.id, upfront, "browser", { note: "browser rent: first minute" });

      // Six digits can be taken already, so a few tries.
      for (let attempt = 0; attempt < 6; attempt += 1) {
        const slot = newSlot((size) => randomBytes(size));
        const [made] = await tx
          .insert(browserSessions)
          .values({
            userId: user.id,
            slot,
            keyHash,
            poolMember: member,
            expiresAt,
            billedThrough: new Date(Date.now() + MINIMUM_MINUTES * 60_000),
            lastActiveAt: new Date(),
            tokensSpent: upfront,
          })
          .onConflictDoNothing()
          .returning({ id: browserSessions.id });
        if (made) return { id: made.id, url: `/u/${slot}/${key}/`, expiresAt: expiresAt.toISOString(), balance };
      }
      throw new Error("no free slot number"); // Undoes the charge too.
    });

    // With the link only when there's something behind it. If it takes longer, they see it start.
    const { id, ...state } = made;
    if (id) {
      await until(async () => {
        const [row] = await db
          .select({ readyAt: browserSessions.readyAt })
          .from(browserSessions)
          .where(eq(browserSessions.id, id));
        return Boolean(row?.readyAt);
      }, 15_000);
    }
    return state;
  } catch (error) {
    if (error instanceof InsufficientFunds) {
      return {
        error: `The browser costs ${TOKENS_PER_MINUTE} tokens a minute, and you can't cover the first one.`,
      };
    }
    console.error("[browser] could not open one:", error);
    return { error: "Could not open a browser just now. Nothing was charged." };
  }
}

export async function closeBrowser(): Promise<BrowserState> {
  const user = await requireUser();

  await db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(browserSessions.userId, user.id), liveWhere()));

  // So the page can say it's saved.
  await until(isSaved(user.id), 12_000);
  return {};
}

/** The caller's live session, for rendering the page. Never includes the key. */
export async function myBrowserSession() {
  const user = await requireUser();

  const [session] = await db
    .select({
      slot: browserSessions.slot,
      expiresAt: browserSessions.expiresAt,
      lastSeenAt: browserSessions.lastSeenAt,
      tokensSpent: browserSessions.tokensSpent,
      createdAt: browserSessions.createdAt,
    })
    .from(browserSessions)
    .where(and(eq(browserSessions.userId, user.id), liveWhere()))
    .limit(1);

  return session ?? null;
}

/** How many whole minutes the caller can currently afford. */
export async function myBrowserMinutes() {
  const user = await requireUser();
  return minutesAffordable(user.balance);
}
