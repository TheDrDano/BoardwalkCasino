"use server";

import { createHash, randomBytes } from "node:crypto";

import { and, desc, eq, gt, isNull, sql } from "drizzle-orm";
import { revalidatePath } from "next/cache";

import { db } from "@/db";
import { browserResets, browserSessions } from "@/db/schema";
import { requireUser } from "@/server/auth";
import { BROWSERS_PAUSED, getFlag } from "@/server/settings";
import { credit, debit, InsufficientFunds } from "@/server/wallet";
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
 * ============================================================================
 * ANY FREE MEMBER, BECAUSE THE PROFILE IS DESTROYED ON EVERY HANDOVER.
 * ============================================================================
 *
 * Members used to be bound to a user for life. That was not a preference — it
 * was the only way to stop Bob inheriting every site Alice had stayed signed
 * into, back when nothing could wipe a profile. It cost a great deal: capacity
 * was measured in PEOPLE rather than in concurrent sessions, so three browsers
 * meant three accounts ever, even if none of them were using one.
 *
 * The wipe agent removed that constraint. A profile is destroyed when a session
 * opens and again when it closes, so a member handed to somebody new has
 * nothing of the last person in it. Assignment is therefore first-free, and a
 * browser returns to the pool the moment its session ends — including when it
 * ends because nobody was there. See IDLE_CLOSE_MS.
 *
 * The URL is `/u/<slot>/<key>/`. Only a hash of the key is stored: the plain
 * key is returned exactly once, at the moment it is issued, and cannot be
 * recovered afterwards.
 */

/** Must match BROWSER_POOL in the compose file. */
const POOL = (process.env.BROWSER_POOL ??
  "casino-browser-1,casino-browser-2,casino-browser-3,casino-browser-4,casino-browser-5,casino-browser-6")
  .split(",")
  .map((entry) => entry.trim())
  .filter(Boolean);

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
 * ============================================================================
 * THE POOL LIST IS AN INTENTION. THIS IS THE FACT.
 * ============================================================================
 *
 * BROWSER_POOL says which browsers are SUPPOSED to be running. Nothing keeps it
 * honest: members 2-6 were removed from the host while the variable stayed, and
 * this function's ancestor happily handed them out. One player got a browser and
 * every player after them was charged for a link to a container that no longer
 * existed — a dead screen with no explanation on it, and the only evidence a
 * line in the router's log that nobody was reading.
 *
 * So a member is not assignable because it is named in an environment variable.
 * It is assignable because something answered on it a moment ago.
 *
 * @returns the reachable members, or null if the router could not be asked.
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

    // Only names we already know. The router is trusted, but a member it named
    // and the app does not have in its pool is a configuration drift, not a
    // browser to hand somebody.
    return live.filter((name): name is string => typeof name === "string" && POOL.includes(name));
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

/**
 * Queues a profile wipe for a browser.
 *
 * ============================================================================
 * CALLED ON BOTH ENDS OF A SESSION, AND BOTH ARE NECESSARY.
 * ============================================================================
 *
 * On CLOSE, so nothing of yours is left in the browser for whoever uses it
 * next. On OPEN, because a session can end in ways that never reach our code —
 * the container is killed, the app restarts mid-session, the meter runs out
 * during a deploy — and in every one of those the wipe-on-close never happened.
 * Wiping on open as well means a session always STARTS clean regardless of how
 * the last one finished, which is the guarantee that actually matters.
 *
 * Upsert rather than insert: two requests in a row are one wipe, not an error.
 */
async function requestWipe(member: string, reason: string, action: "wipe" | "close" = "wipe") {
  await db
    .insert(browserResets)
    .values({ member, reason, action })
    .onConflictDoUpdate({
      target: browserResets.member,
      set: { requestedAt: new Date(), reason, action },
    });
}

const liveWhere = () =>
  and(isNull(browserSessions.revokedAt), gt(browserSessions.expiresAt, sql`now()`));

/** Why no browser could be assigned, which are three different sentences. */
type Assignment = { member: string } | { member: null; reason: "busy" | "down" };

/**
 * The first browser nobody is currently using AND that is actually running.
 *
 * Only LIVE sessions hold a member. A revoked or expired one releases it
 * immediately, because the wipe that follows leaves nothing of the last person
 * behind.
 *
 * FAILING CLOSED WHEN THE ROUTER CANNOT BE ASKED IS THE POINT, not caution. The
 * router is the only path to a browser's screen: if it is not answering, a
 * session issued now is a link that cannot work no matter which member it names.
 * Charging for one and letting the player discover that themselves is the exact
 * failure this check exists to end.
 */
async function memberFor(): Promise<Assignment> {
  const busy = await db
    .selectDistinct({ member: browserSessions.poolMember })
    .from(browserSessions)
    .where(liveWhere());

  const taken = new Set(busy.map((row) => row.member));

  const live = await reachableMembers();
  if (!live) return { member: null, reason: "down" };

  const free = live.find((member) => !taken.has(member));
  if (free) return { member: free };

  // Nothing free. Whether that is "everyone is browsing" or "the containers are
  // gone" decides which sentence the player gets, and they are not the same
  // problem: one resolves itself, the other needs an operator.
  return { member: null, reason: live.length > 0 ? "busy" : "down" };
}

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

  // One live session per person. Re-issuing replaces the old one rather than
  // stacking, so a leaked link stops working the moment a new one is made.
  const existing = await db
    .select({ id: browserSessions.id })
    .from(browserSessions)
    .where(and(eq(browserSessions.userId, user.id), liveWhere()));

  if (existing.length > 0) {
    await db
      .update(browserSessions)
      .set({ revokedAt: new Date() })
      .where(and(eq(browserSessions.userId, user.id), liveWhere()));
  }

  const assignment = await memberFor();

  if (assignment.member === null) {
    if (assignment.reason === "down") {
      return {
        error:
          "The browsers are not running right now, so there is nothing to hand you. Nothing has " +
          "been charged. This one is on us to fix — try again in a few minutes.",
      };
    }

    return {
      error:
        "Every browser is busy right now. They free up as soon as somebody closes one, and an " +
        "unattended one closes itself after a few minutes.",
    };
  }

  const member = assignment.member;

  /**
   * THE FIRST MINUTE IS PAID BEFORE THE SESSION EXISTS.
   *
   * Not for the revenue — one minute is trivial — but because it is the only
   * honest way to fail. Without it, an account with five tokens gets a working
   * link that dies on its first meter tick ten seconds later, which reads as a
   * broken feature rather than an empty balance.
   */
  const upfront = MINIMUM_MINUTES * TOKENS_PER_MINUTE;
  let balance: number;

  try {
    balance = await db.transaction((tx) =>
      debit(tx, user.id, upfront, "browser", { note: "browser rent: first minute" }),
    );
  } catch (error) {
    if (error instanceof InsufficientFunds) {
      return {
        error: `The browser costs ${TOKENS_PER_MINUTE} tokens a minute, and you cannot cover the first one.`,
      };
    }
    throw error;
  }

  // A session always starts from a clean browser. See requestWipe.
  await requestWipe(member, "session opened");

  const key = newKey((size) => randomBytes(size));
  const keyHash = createHash("sha256").update(key).digest("hex");
  const expiresAt = new Date(Date.now() + SESSION_TTL_MS);
  const billedThrough = new Date(Date.now() + MINIMUM_MINUTES * 60_000);

  // The slot has a unique index over live sessions, so a collision is possible
  // in principle. Retrying a handful of times is cheaper and clearer than
  // holding a lock over a six-digit space that is almost entirely empty.
  for (let attempt = 0; attempt < 6; attempt += 1) {
    const slot = newSlot((size) => randomBytes(size));

    try {
      await db.insert(browserSessions).values({
        userId: user.id,
        slot,
        keyHash,
        poolMember: member,
        expiresAt,
        billedThrough,
        lastActiveAt: new Date(),
        tokensSpent: upfront,
      });

      revalidatePath("/browser");
      return {
        url: `/u/${slot}/${key}/`,
        expiresAt: expiresAt.toISOString(),
        balance,
      };
    } catch {
      continue;
    }
  }

  // Every slot attempt collided, which is vanishingly unlikely — but the
  // player has already paid for a session that does not exist, so give it back
  // rather than keeping it.
  await db
    .transaction((tx) => credit(tx, user.id, upfront, "browser", { note: "browser refund" }))
    .catch(() => {});

  return { error: "Could not open a browser just now. Your tokens have been returned." };
}

export async function closeBrowser(): Promise<BrowserState> {
  const user = await requireUser();

  const ended = await db
    .update(browserSessions)
    .set({ revokedAt: new Date() })
    .where(and(eq(browserSessions.userId, user.id), liveWhere()))
    .returning({ member: browserSessions.poolMember });

  // Nothing of theirs is left in the browser for the next person.
  // 'close' rather than 'wipe': the browser shuts down rather than restarting
  // into an empty desktop nobody is looking at.
  for (const row of ended) await requestWipe(row.member, "session closed", "close");

  revalidatePath("/browser");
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
