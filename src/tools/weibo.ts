import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/weibo/*: 30 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerWeiboTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/weibo/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_weibo_hot_search",
    "The current hot search board. 1 credit.",
    {
    },
    post("hot-search"),
  );

  server.tool(
    "get_weibo_hot_search_index",
    "The top hot search entries. 1 credit.",
    {
    },
    post("hot-search/index"),
  );

  server.tool(
    "get_weibo_post",
    "Full detail for a single post by id. 1 credit.",
    {
      id: z.string().min(1)
        .describe("Post id"),
      is_get_long_text: z.string().optional()
        .describe("Return full long-form text (\"true\"/\"false\")"),
    },
    post("post"),
  );

  server.tool(
    "get_weibo_post_comments",
    "Top-level comments on a post. 1 credit.",
    {
      id: z.string().min(1)
        .describe("Post id"),
      count: z.number().int().min(1).max(50).optional(),
      max_id: z.string().optional()
        .describe("Pagination cursor from a previous response"),
    },
    post("post/comments"),
  );

  server.tool(
    "get_weibo_post_likes",
    "Accounts that liked a post. 1 credit.",
    {
      id: z.string().min(1)
        .describe("Post id"),
      attitude_type: z.string().optional(),
    },
    post("post/likes"),
  );

  server.tool(
    "get_weibo_post_reposts",
    "Reposts of a post. 1 credit.",
    {
      id: z.string().min(1)
        .describe("Post id"),
      max_id: z.string().optional(),
    },
    post("post/reposts"),
  );

  server.tool(
    "get_weibo_post_sub_comments",
    "Replies under a post's comments. 1 credit.",
    {
      id: z.string().min(1)
        .describe("Post id"),
      count: z.number().int().min(1).max(50).optional(),
      max_id: z.string().optional()
        .describe("Pagination cursor from a previous response"),
    },
    post("post/sub-comments"),
  );

  server.tool(
    "get_weibo_rankings_entertainment",
    "The entertainment ranking board. 1 credit.",
    {
    },
    post("rankings/entertainment"),
  );

  server.tool(
    "get_weibo_rankings_hot_timeline",
    "Trending posts over a time window. 1 credit.",
    {
      ranking_type: z.string().min(1)
        .describe("e.g. \"hour\", \"day\""),
      since_id: z.string().optional(),
      max_id: z.string().optional(),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("rankings/hot-timeline"),
  );

  server.tool(
    "get_weibo_rankings_life",
    "The lifestyle ranking board. 1 credit.",
    {
    },
    post("rankings/life"),
  );

  server.tool(
    "get_weibo_rankings_social",
    "The social ranking board. 1 credit.",
    {
    },
    post("rankings/social"),
  );

  server.tool(
    "search_weibo_advanced",
    "Keyword search with type and time filters. 1 credit.",
    {
      q: z.string().min(1).max(200)
        .describe("Search keyword"),
      search_type: z.string().optional()
        .describe("e.g. \"hot\", \"realtime\", \"video\""),
      include_type: z.string().optional()
        .describe("e.g. \"pic\", \"video\", \"article\""),
      timescope: z.string().optional()
        .describe("custom:2025-09-01-0:2025-09-08-23"),
      page: z.number().int().min(1).max(50).optional(),
    },
    post("search/advanced"),
  );

  server.tool(
    "search_weibo_ai",
    "AI-assisted answer for a query. 1 credit.",
    {
      query: z.string().min(1).max(200)
        .describe("Search query"),
    },
    post("search/ai"),
  );

  server.tool(
    "search_weibo_pics",
    "Image posts matching a keyword. 1 credit.",
    {
      query: z.string().min(1).max(200)
        .describe("Search keyword"),
      page: z.number().int().min(1).max(50).optional(),
    },
    post("search/pics"),
  );

  server.tool(
    "search_weibo_realtime",
    "Newest posts matching a keyword. 1 credit.",
    {
      query: z.string().min(1).max(200)
        .describe("Search keyword"),
      page: z.number().int().min(1).max(50).optional(),
    },
    post("search/realtime"),
  );

  server.tool(
    "search_weibo_similar",
    "Related search terms and accounts for a keyword. 1 credit.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
    },
    post("search/similar"),
  );

  server.tool(
    "search_weibo_topics",
    "Topics matching a keyword. 1 credit.",
    {
      query: z.string().min(1).max(200)
        .describe("Search keyword"),
      page: z.number().int().min(1).max(50).optional(),
    },
    post("search/topics"),
  );

  server.tool(
    "search_weibo_users",
    "Users matching a keyword and filters. 1 credit.",
    {
      query: z.string().min(1).max(200).optional()
        .describe("Search keyword"),
      page: z.number().int().min(1).max(50).optional(),
      region: z.string().optional()
        .describe("custom:11:1"),
      auth: z.string().optional()
        .describe("e.g. \"org_vip\""),
      gender: z.string().optional()
        .describe("\"man\" or \"woman\""),
      age: z.string().optional()
        .describe("e.g. \"22y\""),
      nickname: z.string().optional(),
      tag: z.string().optional(),
      school: z.string().optional(),
      work: z.string().optional(),
    },
    post("search/users"),
  );

  server.tool(
    "search_weibo_videos",
    "Videos matching a keyword. 1 credit.",
    {
      query: z.string().min(1).max(200)
        .describe("Search keyword"),
      mode: z.string().optional()
        .describe("\"hot\" or \"all\""),
      page: z.number().int().min(1).max(50).optional(),
    },
    post("search/videos"),
  );

  server.tool(
    "get_weibo_user_fans",
    "A user's followers. 1 credit.",
    {
      uid: z.string().min(1),
      page: z.number().int().min(0).max(500).optional(),
    },
    post("user/fans"),
  );

  server.tool(
    "get_weibo_user_following",
    "Accounts a user follows. 1 credit.",
    {
      uid: z.string().min(1),
      page: z.number().int().min(0).max(500).optional(),
    },
    post("user/following"),
  );

  server.tool(
    "get_weibo_user_info",
    "Profile details for a user by id or handle. 1 credit.",
    {
      uid: z.string().min(1).optional()
        .describe("Numeric user id"),
      custom: z.string().min(1).optional()
        .describe("Custom profile handle"),
    },
    post("user/info"),
  );

  server.tool(
    "get_weibo_user_info_detail",
    "Extended profile details for a user. 1 credit.",
    {
      uid: z.string().min(1)
        .describe("Numeric user id"),
    },
    post("user/info-detail"),
  );

  server.tool(
    "get_weibo_user_original_posts",
    "A user's original (non-repost) posts. 1 credit.",
    {
      uid: z.string().min(1),
      page: z.number().int().min(1).max(500).optional(),
      since_id: z.string().optional(),
    },
    post("user/original-posts"),
  );

  server.tool(
    "get_weibo_user_posts",
    "A user's posts, with an optional detail level. 1 credit.",
    {
      uid: z.string().min(1),
      page: z.number().int().min(1).max(500).optional(),
      feature: z.number().int().min(0).max(3).optional()
        .describe("Detail level, 0-3"),
      since_id: z.string().optional()
        .describe("Pagination cursor from a previous response"),
    },
    post("user/posts"),
  );

  server.tool(
    "get_weibo_user_recommend_timeline",
    "The recommended home timeline. 1 credit.",
    {
      refresh: z.number().int().min(0).optional(),
      group_id: z.string().optional(),
      containerid: z.string().optional(),
      extparam: z.string().optional(),
      max_id: z.string().optional(),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("user/recommend-timeline"),
  );

  server.tool(
    "get_weibo_user_search_posts",
    "Search within one user's posts. 1 credit.",
    {
      uid: z.string().min(1),
      q: z.string().optional()
        .describe("Keyword to match within the user's posts"),
      page: z.number().int().min(1).max(500).optional(),
      starttime: z.number().int().optional()
        .describe("Unix start time"),
      endtime: z.number().int().optional()
        .describe("Unix end time"),
      hasori: z.number().int().min(0).max(1).optional(),
      hasret: z.number().int().min(0).max(1).optional(),
      hastext: z.number().int().min(0).max(1).optional(),
      haspic: z.number().int().min(0).max(1).optional(),
      hasvideo: z.number().int().min(0).max(1).optional(),
      hasmusic: z.number().int().min(0).max(1).optional(),
    },
    post("user/search-posts"),
  );

  server.tool(
    "get_weibo_user_video_collection",
    "Videos inside a collection folder. 1 credit.",
    {
      cid: z.string().min(1)
        .describe("Collection id"),
      cursor: z.string().optional(),
      tab_code: z.number().int().optional(),
    },
    post("user/video-collection"),
  );

  server.tool(
    "get_weibo_user_video_collections",
    "A user's video collection folders. 1 credit.",
    {
      uid: z.string().min(1)
        .describe("Numeric user id"),
    },
    post("user/video-collections"),
  );

  server.tool(
    "get_weibo_user_videos",
    "A user's published videos. 1 credit.",
    {
      uid: z.string().min(1),
      cursor: z.string().optional()
        .describe("Pagination cursor from a previous response"),
    },
    post("user/videos"),
  );
}
