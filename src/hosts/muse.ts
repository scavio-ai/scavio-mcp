// The Meta Muse Connector Platform endpoint (platform.muse.ai). Bound to /muse.
//
// Shopping set, not the broad or minimal one (guidelines + policies read 2026-12-17):
// Muse already browses, so page readers are "a wrapper around public pages", while
// live price and stock data is the qualifying "live inventory analysis" case; the
// policies bar data about people on Meta, identifying people and profile building,
// so no social, people or contact tools. OAuth client registers itself via DCR.
// Plan: gtm/directories/native/11-meta-muse.md.
import { MUSE_CLIENT_SOURCE } from "../lib/client.js";
import { shopping } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const MUSE_INSTRUCTIONS =
  "Scavio returns live product data from major US retailers for the signed-in Scavio account: product search results, " +
  "product details, current prices and offers, in-store stock and nearby store locations at Amazon, Walmart, Target, Costco, " +
  "Home Depot, Lowe's and Best Buy, and Google Shopping results that compare sellers across stores. All tools only read data; " +
  "none buys, reserves or changes anything. Use them when the user wants a current price, wants to know whether an item is in " +
  "stock at a store near them, or wants to compare the same product across retailers. Each call uses the user's Scavio plan.";

export const muse: HostProfile = {
  id: "muse",
  clientSource: MUSE_CLIENT_SOURCE,
  register: shopping("Muse"),
  instructions: MUSE_INSTRUCTIONS,
};
