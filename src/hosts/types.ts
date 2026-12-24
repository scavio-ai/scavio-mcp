import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";

/**
 * One AI app's directory endpoint, served at POST /<id> with its own OAuth
 * protected-resource metadata at /.well-known/oauth-protected-resource/<id>.
 *
 * Every host gets a fixed, reviewed tool set: a directory approves exactly what
 * its reviewers saw, so the endpoint ignores SCAVIO_PLATFORMS and per-connection
 * platform overrides. Change a live host's tools only as a new listing version.
 */
export interface HostProfile {
  /** URL path segment, lowercase letters and digits only. Never rename a live one: the listing is bound to it. */
  id: string;
  /** Sent as X-Client-Source, so calls from this app are counted apart in api_call_logs. */
  clientSource: string;
  /** Registers the host's tool set. Made by toolsets.ts, which also names the set and the app. */
  register: {
    (server: McpServer, getClient: () => ScavioClient): void;
    /** The HTTP server builds each named set once and shares it between hosts. */
    readonly set: "chatgpt" | "chatgpt-v2" | "broad" | "minimal" | "shopping" | "search";
    /** Display name used in the reconnect message. */
    readonly app: string;
    /** The set this app was served before; its inputs keep working (lib/previous-tools.ts). */
    readonly previous?: HostProfile["register"];
  };
  /**
   * MCP server instructions returned by initialize (the host adds them to the model's
   * system prompt). Optional; a host without them sends none, as before 2026-12-17.
   */
  instructions?: string;
  /**
   * The app sends many calls at once: the API lets it run 10 on every plan, or as many as
   * the balance pays for (owner 2026-12-22: ChatGPT only). The rest wait in lib/slots.ts.
   */
  moreCallsAtOnce?: boolean;
  /** What a call says when the account has no credits. Optional; the default names no next step. */
  outOfCredits?: string;
}
