/**
 * Every AI-app directory endpoint. To add a host: create src/hosts/<id>.ts
 * exporting a HostProfile (pick a tool set from toolsets.ts), add it to HOSTS,
 * and test its sign-in end to end in that app before submitting the listing.
 * Plans per app: gtm/directories/native/ in the scavio workspace.
 */
import type { HostProfile } from "./types.js";
import { chatgpt } from "./chatgpt.js";
import { claude } from "./claude.js";
import { gemini } from "./gemini.js";
import { perplexity } from "./perplexity.js";
import { manus } from "./manus.js";
import { mistral } from "./mistral.js";
import { openbot } from "./openbot.js";
import { muse } from "./muse.js";
import { grokbuild } from "./grokbuild.js";

export type { HostProfile } from "./types.js";

export const HOSTS: readonly HostProfile[] = [chatgpt, claude, gemini, perplexity, manus, mistral, openbot, muse, grokbuild];

/** Paths a host id may not take: the default endpoint and the server's own routes. */
const RESERVED = new Set(["mcp", "health", "authorize", "token", "register", "oauth", "callback"]);

export function validateHosts(hosts: readonly HostProfile[]): void {
  const seen = new Set<string>();
  for (const h of hosts) {
    if (!/^[a-z0-9]+$/.test(h.id)) throw new Error(`[scavio-mcp] host id "${h.id}" must be lowercase letters and digits`);
    if (RESERVED.has(h.id)) throw new Error(`[scavio-mcp] host id "${h.id}" is reserved`);
    if (seen.has(h.id)) throw new Error(`[scavio-mcp] duplicate host id "${h.id}"`);
    if (!h.clientSource.startsWith("scavio-mcp-")) throw new Error(`[scavio-mcp] host "${h.id}" clientSource must start with scavio-mcp-`);
    seen.add(h.id);
  }
}

validateHosts(HOSTS);
