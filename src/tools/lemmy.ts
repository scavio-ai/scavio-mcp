import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Lemmy: 4 endpoints under /api/v1/lemmy/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerLemmyTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/lemmy/");

  server.tool(
    "search_lemmy",
    "Posts that match a keyword, as seen from one Lemmy server, 20 a page, with score, votes and comment count. 1 credit (2 from January 31, 2027) per page.",
    {
      keyword: z.string().min(1).describe("Search words. Example: linux."),
      instance: z.string().min(1).optional().describe("Lemmy server to read from. Default lemmy.world. The answer is the network as that server sees it."),
      sort: z.enum(["hot", "active", "new", "top", "most_comments", "new_comments"]).optional().describe("Order of the posts. Default hot."),
      time_range: z.enum(["hour", "6_hours", "12_hours", "day", "week", "month", "3_months", "6_months", "9_months", "year", "all"]).optional().describe("Period for sort top. Default week. Works only with sort top."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_lemmy_feed",
    "Posts from all communities a Lemmy server knows, 20 a page. 1 credit (2 from January 31, 2027) per page.",
    {
      instance: z.string().min(1).optional().describe("Lemmy server to read from. Default lemmy.world. The answer is the network as that server sees it."),
      sort: z.enum(["hot", "active", "new", "top", "most_comments", "new_comments"]).optional().describe("Order of the posts. Default active."),
      time_range: z.enum(["hour", "6_hours", "12_hours", "day", "week", "month", "3_months", "6_months", "9_months", "year", "all"]).optional().describe("Period for sort top. Default week. Works only with sort top."),
      cursor: cursor(),
    },
    post("feed"),
  );

  server.tool(
    "get_lemmy_community_posts",
    "On Lemmy, posts of one community, 20 a page, with score, votes and comment count. 1 credit (2 from January 31, 2027) per page.",
    {
      community: z.string().min(1).describe("Community name, name@server for a community of another server, or a community link. Example: technology."),
      instance: z.string().min(1).optional().describe("Lemmy server to read from. Default lemmy.world. The answer is the network as that server sees it."),
      sort: z.enum(["hot", "active", "new", "top", "most_comments", "new_comments"]).optional().describe("Order of the posts. Default hot."),
      time_range: z.enum(["hour", "6_hours", "12_hours", "day", "week", "month", "3_months", "6_months", "9_months", "year", "all"]).optional().describe("Period for sort top. Default week. Works only with sort top."),
      cursor: cursor(),
    },
    post("community/posts"),
  );

  server.tool(
    "get_lemmy_community_comments",
    "On Lemmy, comments on the posts of one community, 10 a page. 1 credit (2 from January 31, 2027) per page. Each comment carries its votes, its depth and the post it belongs to. sort orders the posts the comments are taken from.",
    {
      community: z.string().min(1).describe("Community name, name@server for a community of another server, or a community link. Example: technology."),
      instance: z.string().min(1).optional().describe("Lemmy server to read from. Default lemmy.world. The answer is the network as that server sees it."),
      sort: z.enum(["hot", "active", "new", "top", "most_comments", "new_comments"]).optional().describe("Order of the posts. Default most_comments."),
      time_range: z.enum(["hour", "6_hours", "12_hours", "day", "week", "month", "3_months", "6_months", "9_months", "year", "all"]).optional().describe("Period for sort top. Default week. Works only with sort top."),
      cursor: cursor(),
    },
    post("community/comments"),
  );
}
