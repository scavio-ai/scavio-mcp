import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// SSPAI: 1 endpoint under /api/v1/sspai/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerSspaiTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/sspai/");

  server.tool(
    "get_sspai_recommended",
    "Articles recommended on the front page of SSPAI, a Chinese site about apps, devices and productivity, about 10 a page: title, excerpt, author, cover, like and comment counts, and whether the article is free to read. 6 credits (12 from January 31, 2027) per page. Full text and keyword search are not available. Content is in Chinese.",
    {
      cursor: cursor(),
    },
    post("recommended"),
  );
}
