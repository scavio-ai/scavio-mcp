import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// LowEndTalk: 3 endpoints under /api/v1/lowendtalk/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerLowendtalkTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/lowendtalk/");

  server.tool(
    "get_lowendtalk_latest",
    "Recent discussions across LowEndTalk in the site's order, 20 a page and up to 100 in total, with title, category, author, date and the first 300 or so characters of the opening post. 1 credit per page. The full opening post is not available.",
    {
      cursor: cursor(),
    },
    post("latest"),
  );

  server.tool(
    "get_lowendtalk_category_posts",
    "Recent discussions in one LowEndTalk category, 20 a page and up to 100 in total, with the first 300 or so characters of the opening post. 1 credit per page. The full opening post is not available.",
    {
      category: z.string().min(1).describe("Category slug as in lowendtalk.com/categories/offers, e.g. offers, general, help, providers, requests."),
      cursor: cursor(),
    },
    post("category/posts"),
  );

  server.tool(
    "get_lowendtalk_post_comments",
    "Replies in a LowEndTalk discussion, oldest first, up to 30 a page, with the full text. 1 credit per page. The opening post is not among them.",
    {
      url: z.string().min(1).describe("Discussion link, or its number. Example: https://lowendtalk.com/discussion/223558"),
      cursor: cursor(),
    },
    post("post/comments"),
  );
}
