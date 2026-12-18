/**
 * Queue calls past an account's concurrency cap instead of failing them.
 *
 * Assistants send several tool calls at once, and the API refuses the ones over
 * the plan's cap (429, "Concurrency limit exceeded") without running or charging
 * them. The refusal names the cap, so the rest of the burst waits here for a
 * slot. Nothing is limited until the API has refused a call, and the cap is
 * forgotten once the account has no calls left, so a plan change applies at once.
 */
import { ApiError } from "./errors.js";

/** How long one call waits for a slot before the model sees the refusal. */
export const SLOT_WAIT_MS = 20_000;
/** First retry when no call of ours ends sooner: the slot may be held by the customer's own scripts. */
const FIRST_RETRY_MS = 1_000;
/** Longest pause before looking again, so a slot freed elsewhere is never slept through. */
const MAX_RETRY_MS = 2_000;

interface Account {
  /** Calls inside withSlot, waiting or running. */
  calls: number;
  running: number;
  cap: number;
  waiting: (() => void)[];
}

const accounts = new Map<string, Account>();

/** The cap named by a concurrency refusal; undefined for every other error, the crawl and batch job limit included. */
function refusedAtCap(err: unknown): number | undefined {
  if (!(err instanceof ApiError) || err.status !== 429) return undefined;
  const cap = err.body?.concurrency;
  return typeof cap === "number" && cap > 0 ? cap : undefined;
}

/** Resolves when a call ends, or after `ms`. */
function slotFreed(account: Account, ms: number): Promise<void> {
  return new Promise((resolve) => {
    const wake = () => {
      clearTimeout(timer);
      resolve();
    };
    const timer = setTimeout(() => {
      account.waiting.splice(account.waiting.indexOf(wake), 1);
      resolve();
    }, ms);
    account.waiting.push(wake);
  });
}

export async function withSlot<T>(apiKey: string, run: () => Promise<T>, waitMs = SLOT_WAIT_MS): Promise<T> {
  const account = accounts.get(apiKey) ?? { calls: 0, running: 0, cap: Infinity, waiting: [] };
  accounts.set(apiKey, account);
  account.calls++;
  const deadline = Date.now() + waitMs;
  try {
    for (let retry = FIRST_RETRY_MS; ; retry = Math.min(retry * 2, MAX_RETRY_MS)) {
      while (account.running >= account.cap && Date.now() < deadline) {
        await slotFreed(account, Math.min(MAX_RETRY_MS, deadline - Date.now()));
      }
      account.running++;
      let refused = false;
      try {
        return await run();
      } catch (err) {
        const cap = refusedAtCap(err);
        if (cap === undefined || Date.now() >= deadline) throw err;
        account.cap = cap;
        refused = true;
      } finally {
        account.running--;
        // A refused call held no slot, so it frees none: waking another would only get that one refused too.
        if (!refused) account.waiting.shift()?.();
      }
      await slotFreed(account, Math.max(0, Math.min(retry, deadline - Date.now())));
    }
  } finally {
    if (--account.calls === 0) accounts.delete(apiKey);
  }
}

/** For tests: accounts with calls in progress. */
export const busyAccounts = (): number => accounts.size;
