// The Manus connector catalog endpoint (manus.im Connectors). Bound to /manus.
//
// Broad set, the one OpenAI approved for /chatgpt: Manus publishes no content policy,
// tool-count limit or submission form for catalog connectors (docs + help center read
// 2026-12-17), and its catalog already carries general web-data servers (Apify,
// Bright Data, Firecrawl, Exa, Tavily, Parallel). Manus has its own browser, so the
// value a listing adds is the structured retail, video and property data the broad set
// carries. If review asks for a narrower set, switch to reviewedMinimal as a new
// listing version. OAuth client registers itself via DCR.
// Plan: gtm/directories/native/07-manus.md.
import { MANUS_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedBroad } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const MANUS_INSTRUCTIONS =
  "Scavio returns structured, real-time data from public web sources for the signed-in Scavio account: Google search, news, " +
  "shopping and Maps results; product prices, availability, offers and reviews from major US retailers such as Amazon, Walmart, " +
  "Target, Costco and Home Depot; YouTube, TikTok and Instagram public posts and video details; Zillow, Redfin and Realtor.com " +
  "listings; the content of a public web page as markdown; and a company's published contact details from its own website. " +
  "Prefer these tools over opening the site in a browser when the task needs structured data (a price, a stock level, a listing, " +
  "a transcript, many pages of one site). Each call spends credits from the user's Scavio plan.";

export const manus: HostProfile = {
  id: "manus",
  clientSource: MANUS_CLIENT_SOURCE,
  register: reviewedBroad("Manus"),
  instructions: MANUS_INSTRUCTIONS,
};
