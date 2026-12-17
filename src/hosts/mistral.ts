// The Mistral Vibe (formerly Le Chat) connector endpoint. Bound to /mistral.
//
// Broad set, the /chatgpt one: Mistral publishes no connector policy and its MCP
// Connectors directory is curated by Mistral through partner contact (read 2026-12-17),
// so the set another directory already approved goes in front of them. The id is
// "mistral", not "lechat": Le Chat was renamed Vibe in May 2026.
// Plan: gtm/directories/native/06-le-chat.md.
import { MISTRAL_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedBroad } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const MISTRAL_INSTRUCTIONS =
  "Scavio returns structured, real-time data from public web sources for the signed-in Scavio account: Google search, news, " +
  "shopping and Maps results; product prices, availability, offers and reviews from major retailers such as Amazon, Walmart, " +
  "Target, Costco and Home Depot; YouTube, TikTok and Instagram public posts and video details; Zillow, Redfin and Realtor.com " +
  "listings; the content of a public web page as markdown; and a company's published contact details from its own website. " +
  "Use these tools when the user asks for current structured data (a price, a stock level, a listing, a transcript) rather than " +
  "a general answer. Each call spends credits from the user's Scavio plan.";

export const mistral: HostProfile = {
  id: "mistral",
  clientSource: MISTRAL_CLIENT_SOURCE,
  register: reviewedBroad("Mistral Vibe"),
  instructions: MISTRAL_INSTRUCTIONS,
};
