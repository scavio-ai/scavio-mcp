import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

export function registerRedditTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/reddit/");

  server.tool(
    "search_reddit",
    "Search Reddit posts, with each post's text, by relevance: no sort or filter. 1 credit per page.",
    {
      query: z.string().min(1).max(500).describe("Search words."),
      cursor: cursor(),
    },
    v2("search"),
  );

  server.tool(
    "get_reddit_post",
    "Get one Reddit post by id, link or share link: title, text, score, comment count, author and date. Comments are in get_reddit_post_comments. 1 credit.",
    {
      post_id: z.string().min(1).optional().describe("Post fullname (t3_...) or bare id. Either this or url."),
      url: z.string().url().optional().describe("Post link or share link, instead of post_id."),
    },
    v2("post"),
  );

  server.tool(
    "get_reddit_search_suggestions",
    "Get Reddit search autocomplete suggestions. 1 credit.",
    {
      query: z.string().min(1).max(500).describe("Start of a search."),
    },
    v2("search/suggestions"),
  );

  server.tool(
    "get_reddit_post_comments",
    "Get comments on a Reddit post, in Reddit's own order. Each carries a reply_cursor for get_reddit_comment_replies. 1 credit per page.",
    {
      post_id: z.string().min(1).describe("Post fullname, e.g. 't3_1v6ngaf', or the bare id."),
      cursor: cursor(),
    },
    v2("post/comments"),
  );

  server.tool(
    "get_reddit_comment_replies",
    "Get replies to a Reddit comment, including replies to replies, in one batch. 1 credit.",
    {
      post_id: z.string().min(1).describe("Post fullname, e.g. 't3_1v6ngaf', or the bare id."),
      cursor: z.string().min(1).describe("reply_cursor of a comment from get_reddit_post_comments, sent with the same post_id within 24 hours."),
    },
    v2("post/comments/replies"),
  );

  server.tool(
    "get_reddit_subreddit",
    "Get a subreddit: members, weekly visitors, description, type and creation date. 1 credit.",
    {
      subreddit: z.string().min(1).max(100).describe("Subreddit name without r/."),
    },
    v2("subreddit"),
  );

  server.tool(
    "get_reddit_subreddit_posts",
    "List posts in a subreddit. 1 credit per page.",
    {
      subreddit: z.string().min(1).max(100).describe("Subreddit name without r/."),
      sort: z.enum(["HOT", "NEW", "TOP", "BEST", "RISING"]).optional().describe("Order of the posts. Default HOT."),
      cursor: cursor(),
    },
    v2("subreddit/posts"),
  );

  server.tool(
    "get_reddit_user",
    "Get a Reddit user's profile and karma. 1 credit.",
    {
      username: z.string().min(1).max(100).describe("Username without u/."),
    },
    v2("user"),
  );

  server.tool(
    "get_reddit_user_posts",
    "List the posts a Reddit user submitted. 1 credit per page.",
    {
      username: z.string().min(1).max(100).describe("Username without u/."),
      sort: z.enum(["NEW", "HOT", "TOP", "BEST"]).optional().describe("Order of the posts. Default NEW."),
      cursor: cursor(),
    },
    v2("user/posts"),
  );

  server.tool(
    "get_reddit_user_comments",
    `List a Reddit user's comments. Paginate with next_cursor. 1 credit.`,
    {
      username: z.string().min(1).max(100)
        .describe("Username without u/."),
      sort: z.enum(["HOT", "NEW", "TOP", "BEST", "CONTROVERSIAL"]).default("NEW")
        .describe("Sort order."),
      cursor: z.string().optional()
        .describe("Cursor from data.next_cursor."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/reddit/user/comments", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_reddit_popular",
    "Get Reddit's site-wide popular feed. 1 credit per page.",
    {
      cursor: cursor(),
    },
    v2("popular"),
  );

  server.tool(
    "get_reddit_trending",
    "Get Reddit's trending searches now. 1 credit.",
    {},
    v2("trending"),
  );

  // Shapes mirror backend/src/routes/reddit.ts. No zod `.default()`: the MCP
  // SDK would post a defaulted field on every call.
  server.tool(
    "search_reddit_comments",
    `Search Reddit comments by keyword (data.results): comment text, author, score, date, permalink, plus the post and subreddit it was left on. Sort by relevance, hot, top or new. Paginate with next_cursor/has_more. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Search query."),
      sort: z.enum(["RELEVANCE", "HOT", "TOP", "NEW"]).optional()
        .describe("RELEVANCE (default), HOT, TOP or NEW."),
      cursor: z.string().optional()
        .describe("Pagination cursor from data.next_cursor."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/reddit/search/comments", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "search_reddit_subreddits",
    `Find subreddits by keyword (data.results): name, description, subscriber count, NSFW and quarantine flags, URL. Paginate with next_cursor/has_more. 1 credit.`,
    {
      query: z.string().min(1).max(500)
        .describe("Search query."),
      cursor: z.string().optional()
        .describe("Pagination cursor from data.next_cursor."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/reddit/search/subreddits", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );
}
