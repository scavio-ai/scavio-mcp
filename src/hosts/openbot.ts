// The OpenBot Marketplace endpoint (Apps tab). Bound to /openbot.
//
// Broad set, the one OpenAI approved for /chatgpt: OpenBot lists apps through a PR to
// openbot-hub/openbot (marketplace/plugin-catalog/plugins/<slug>/plugin.json) and
// publishes no content policy or tool-count limit (docs read 2026-12-17). Its agents
// run on Claude Code (tool search on), Codex, Gemini and Grok, and they already have
// their own web search, so the value a listing adds is the structured retail, video
// and property data the broad set carries. If a provider chokes on the list size,
// switch to reviewedMinimal as a new listing version.
// Sign-in: OpenBot is the OAuth client, by DCR or its client metadata document
// https://openbot.run/oauth/mcp-client.json, redirect http://127.0.0.1:28417/mcp-auth
// (or /callback). Plan: gtm/directories/native/08-openbot.md.
import { OPENBOT_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedBroad } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const OPENBOT_INSTRUCTIONS =
  "Scavio returns structured, real-time data from public web sources for the signed-in Scavio account: Google search, news, " +
  "shopping and Maps results; product prices, availability, offers and reviews from major US retailers such as Amazon, Walmart, " +
  "Target, Costco and Home Depot; YouTube, TikTok and Instagram public posts and video details; Zillow, Redfin and Realtor.com " +
  "listings; the content of a public web page as markdown; and a company's published contact details from its own website. " +
  "Use these tools when a task needs current structured data (a price, a stock level, a listing, a transcript) as JSON rather " +
  "than a general web answer. Each call spends credits from the user's Scavio plan.";

export const openbot: HostProfile = {
  id: "openbot",
  clientSource: OPENBOT_CLIENT_SOURCE,
  register: reviewedBroad("OpenBot"),
  instructions: OPENBOT_INSTRUCTIONS,
};
