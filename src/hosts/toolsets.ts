/**
 * The reviewed tool sets a host can serve. Pick one for a new host instead of
 * building a new set, so its listing goes in front of reviewers with tools and
 * wording another directory already approved.
 *
 *  - reviewedBroad: the set OpenAI approved for /chatgpt on 2026-12-02: Google,
 *    page reading, company lookup, plus the broad retail, video and property tools.
 *  - chatgptPlugin: reviewedBroad with the changes made to /chatgpt since
 *    (CHATGPT_ADDED and CHATGPT_REMOVED in chatgpt-app.ts). Only for /chatgpt.
 *  - reviewedMinimal: the /claude set (passed Anthropic's policy scan 2026-11-30):
 *    page reading and company lookup only, no named-platform tools.
 *  - claudeReading: reviewedMinimal without company_enrich. Only for /claude
 *    (connector resubmitted 2026-12-22 after the people-details finding).
 *  - reviewedSearch: reviewedMinimal plus search_google, with the /chatgpt
 *    wording for it. For directories that list web-search tools but whose
 *    agents cap the tool count (Grok Build), so the broad set would be cut.
 *
 * `app` is the app's display name, used in the reconnect message
 * ("Reconnect Scavio in <app> and try again").
 */
import type { HostProfile } from "./types.js";
import {
  registerChatgptAppTools,
  registerChatgptPluginTools,
  registerClaudeDirectoryTools,
  registerClaudeReadingTools,
  registerSearchTools,
  registerShoppingDirectoryTools,
} from "../tools/index.js";

export type Register = HostProfile["register"];

/** Apps on the same set differ only in the name shown to reconnect, so they share one built copy. */
const forApp = (
  set: Register["set"],
  app: string,
  register: (...args: [...Parameters<Register>, string]) => void,
): Register => Object.assign((...args: Parameters<Register>) => register(...args, app), { set, app });

export const reviewedBroad = (app: string): Register =>
  forApp("broad", app, registerChatgptAppTools);

export const chatgptPlugin = (app: string): Register =>
  forApp("chatgpt", app, registerChatgptPluginTools);

export const reviewedMinimal = (app: string): Register =>
  forApp("minimal", app, registerClaudeDirectoryTools);

export const claudeReading = (app: string): Register =>
  forApp("reading", app, registerClaudeReadingTools);

/**
 * Read-only shopping set (first used by /muse, 2026-12-17): search, product,
 * prices, store stock and stores at Amazon, Walmart, Target, Costco, Home Depot,
 * Lowe's, Best Buy, plus Google Shopping. For directories that reject page
 * readers ("the app already has a browser") and any people or social data.
 */
export const shopping = (app: string): Register =>
  forApp("shopping", app, registerShoppingDirectoryTools);

export const reviewedSearch = (app: string): Register =>
  forApp("search", app, registerSearchTools);
