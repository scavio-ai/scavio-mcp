import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Behance: 1 endpoint under /api/v1/behance/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerBehanceTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/behance/");

  server.tool(
    "search_behance_users",
    "On Behance, designers, studios and other creatives that match a keyword (a name or a field of work), 20 a page, with location, company, social links, and follower, appreciation and view counts. 1 credit (2 from January 31, 2027) per page. Finds people, not projects.",
    {
      keyword: z.string().min(1).describe("Search words. Example: branding."),
      cursor: cursor(),
    },
    post("search/users"),
  );
}
