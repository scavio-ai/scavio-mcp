// The Grok Build (formerly Cursor) Marketplace plugin endpoint. Bound to /grokbuild.
//
// Grok Bot installs from the same marketplace (cursor.com/marketplace, checked
// 2026-12-17), so one accepted plugin serves both apps.
//
// Search set: the minimal tools plus search_google. The marketplace lists web-search
// and page-reading plugins (Firecrawl, Exa, Apify), so search is in scope, but Cursor
// sent only the first 40 MCP tools to its agent and Grok Build documents no higher cap,
// so the 344-tool broad set would be cut. Change the set only as a new plugin version.
// Sign-in: DCR; the desktop app registers its fixed callbacks (web and desktop) itself.
// Plan: gtm/directories/native/10-grok-build-cursor.md.
import { GROKBUILD_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedSearch } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const GROKBUILD_INSTRUCTIONS =
  "Scavio gives the agent live web data for the signed-in Scavio account: Google search results as structured JSON " +
  "(organic results, AI Overview, related questions), the content of a public web page as clean markdown or text, every URL " +
  "of a website, a crawl of a site or a list of pages as one job, and a company's published contact details from its own " +
  "website. Use search_google for current information, docs, changelogs or error messages, then extract_url to read a " +
  "result in full. Each call spends credits from the user's Scavio plan; crawls and batch reads run as jobs that return an " +
  "id to check later.";

export const grokbuild: HostProfile = {
  id: "grokbuild",
  clientSource: GROKBUILD_CLIENT_SOURCE,
  register: reviewedSearch("Grok Build"),
  instructions: GROKBUILD_INSTRUCTIONS,
};
