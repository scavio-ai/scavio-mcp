import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Hacker News: 6 endpoints under /api/v1/hackernews/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerHackernewsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/hackernews/");

  server.tool(
    "search_hackernews",
    "On Hacker News, stories that match a keyword, 20 a page, by relevance or newest first, with points and comment count. 3 credits (6 from January 31, 2027) per page. Up to 50 pages.",
    {
      keyword: z.string().min(1).describe("Search words. Example: postgres."),
      sort: z.enum(["relevance", "latest"]).optional().describe("Default relevance."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_hackernews_front_page",
    "The stories on the Hacker News front page now, up to 30, in the order of the page. 4 credits (8 from January 31, 2027).",
    {},
    post("front-page"),
  );

  server.tool(
    "get_hackernews_ask_hn",
    "On Hacker News, Ask HN posts, newest first, 20 a page, with the text of the question. 3 credits (6 from January 31, 2027) per page.",
    {
      cursor: cursor(),
    },
    post("ask"),
  );

  server.tool(
    "get_hackernews_show_hn",
    "On Hacker News, Show HN posts, newest first, 20 a page, with the link that was submitted. 3 credits (6 from January 31, 2027) per page.",
    {
      cursor: cursor(),
    },
    post("show"),
  );

  server.tool(
    "get_hackernews_post_comments",
    "On Hacker News, the comments of a story in thread order, 100 a page. 10 credits (21 from January 31, 2027) per page. Each comment carries its depth and the item it answers. A story without comments answers an empty list.",
    {
      url: z.string().min(1).describe("Link of the story, or its number. Example: https://news.ycombinator.com/item?id=8863"),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_hackernews_profile",
    "A Hacker News user: karma and the text of the profile. 1 credit. Usernames are case-sensitive.",
    {
      username: z.string().min(1).describe("Username, or a profile link. Example: pg."),
    },
    post("profile"),
  );
}
