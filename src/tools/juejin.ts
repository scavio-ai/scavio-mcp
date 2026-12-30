import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";

// Juejin: 1 endpoint under /api/v1/juejin/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerJuejinTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/juejin/");

  server.tool(
    "get_juejin_recommended",
    "Articles from the recommended feed of Juejin, a Chinese developer community, up to 18 at a time: title, excerpt, author, tags, cover, and view, like, comment and bookmark counts. 10 credits (21 from January 31, 2027). The feed changes over time; there is no second page. Full text, comments and keyword search are not available. Content is in Chinese.",
    {},
    post("recommended"),
  );
}
