// The Perplexity Plugins marketplace endpoint (connector proposal form). Bound to /perplexity.
//
// Broad set, the one OpenAI approved for /chatgpt: Perplexity publishes no content
// policy or tool-count limit for connectors (help center read 2026-12-17), and its
// own web search already answers general queries, so the value a listing adds is the
// structured retail, video and property data the broad set carries. If review asks
// for a narrower set, switch to reviewedMinimal as a new listing version.
// OAuth callbacks: https://www.perplexity.ai/rest/connections/oauth_callback and
// https://enterprise.perplexity.ai/rest/connections/oauth_callback, registered via DCR.
// Plan: gtm/directories/native/02-perplexity.md.
import { PERPLEXITY_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedBroad } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const PERPLEXITY_INSTRUCTIONS =
  "Scavio returns structured, real-time data from public web sources for the signed-in Scavio account: Google search, news, " +
  "shopping and Maps results; product prices, availability, offers and reviews from major US retailers such as Amazon, Walmart, " +
  "Target, Costco and Home Depot; YouTube, TikTok and Instagram public posts and video details; Zillow, Redfin and Realtor.com " +
  "listings; the content of a public web page as markdown; and a company's published contact details from its own website. " +
  "Use these tools when the user asks for current structured data (a price, a stock level, a listing, a transcript) rather than " +
  "a general web answer. Each call spends credits from the user's Scavio plan.";

export const perplexity: HostProfile = {
  id: "perplexity",
  clientSource: PERPLEXITY_CLIENT_SOURCE,
  register: reviewedBroad("Perplexity"),
  instructions: PERPLEXITY_INSTRUCTIONS,
};
