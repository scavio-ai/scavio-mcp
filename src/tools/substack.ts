import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Substack: 7 endpoints under /api/v1/substack/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerSubstackTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/substack/");

  server.tool(
    "search_substack",
    "Substack publications and writers that match a keyword, 10 a page, with description, author and subscriber count where Substack shows it. 1 credit (2 from January 31, 2027) per page. Large subscriber counts are rounded by Substack.",
    {
      keyword: z.string().min(1).describe("Search words. Example: technology."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "search_substack_posts",
    "Posts across all of Substack that match a keyword, up to 12 a page, with an excerpt, like, comment and restack counts, word count and the publication's subscriber count. 2 credits per page.",
    {
      keyword: z.string().min(1).describe("Search words. Example: semiconductor."),
      cursor: cursor(),
    },
    post("search/posts"),
  );

  server.tool(
    "get_substack_publication",
    "One Substack publication by link: name, description, language, own domain, author, images and whether it sells paid subscriptions. 1 credit (2 from January 31, 2027). The subscriber count is often not shown.",
    {
      url: z.string().min(1).describe("The publication's link, on substack.com or its own domain, or the name before .substack.com. Example: https://lenny.substack.com"),
    },
    post("publication"),
  );

  server.tool(
    "get_substack_publication_posts",
    "On Substack, posts of a publication, newest first, 10 a page, with preview text, audience, like, comment and restack counts and word count. 1 credit (2 from January 31, 2027) per page. Limit them to a date range with since and until.",
    {
      url: z.string().min(1).describe("The publication's link, on substack.com or its own domain, or the name before .substack.com. Example: https://lenny.substack.com"),
      since: z.string().min(1).optional().describe("Only posts published on or after this date (YYYY-MM-DD). Example: 2026-10-01."),
      until: z.string().min(1).optional().describe("Only posts published on or before this date (YYYY-MM-DD). Example: 2026-12-01."),
      cursor: cursor(),
    },
    post("publication/posts"),
  );

  server.tool(
    "get_substack_post",
    "One Substack post by link: title, subtitle, preview text, audience, tags, like, comment and restack counts, word count, author and publication. 1 credit (2 from January 31, 2027). The full body is not included.",
    {
      url: z.string().min(1).describe("Post link, as returned in url by get_substack_publication_posts. Example: https://www.generativevalue.com/p/an-overview-of-the-semiconductor"),
    },
    post("post"),
  );

  server.tool(
    "get_substack_post_comments",
    "On Substack, comments and replies on a post, 20 a page. 1 credit (2 from January 31, 2027) per page. A reply carries the id of the comment it answers. Empty when a publication keeps its comments to subscribers.",
    {
      url: z.string().min(1).describe("Post link, as returned in url by get_substack_publication_posts. Example: https://www.generativevalue.com/p/an-overview-of-the-semiconductor"),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_substack_user_notes",
    "On Substack, a writer's Notes feed, newest first, 25 a page: their short notes and the posts they restacked. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).describe("Substack username, with or without @, or a profile link. Example: lenny."),
      cursor: cursor(),
    },
    post("user/notes"),
  );
}
