import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Juejin: 1 endpoint under /api/v1/juejin/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerJuejinTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/juejin/");

  server.tool(
    "get_juejin_recommended",
    "Articles from the recommended feed of Juejin, a Chinese developer community, up to 18 a page: title, excerpt, author, tags, cover, and view, like, comment and bookmark counts. 10 credits per page. Later pages repeat some articles, so remove duplicates by id; the feed usually ends after three or four pages. Full text, comments and keyword search are not available. Content is in Chinese.",
    {
      cursor: cursor(),
    },
    post("recommended"),
  );
}
