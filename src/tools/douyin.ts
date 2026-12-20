import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/douyin/*: 27 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerDouyinTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/douyin/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_douyin_hashtag",
    "Details for a hashtag. 1 credit.",
    {
      ch_id: z.string().min(1)
        .describe("Hashtag id"),
    },
    post("hashtag"),
  );

  server.tool(
    "get_douyin_hashtag_videos",
    "Videos under a hashtag. 1 credit.",
    {
      ch_id: z.string().min(1),
      cursor: z.number().int().min(0).optional(),
      count: z.number().int().min(1).max(50).optional(),
      sort_type: z.number().int().optional()
        .describe("0=comprehensive, 1=most liked, 2=latest"),
    },
    post("hashtag/videos"),
  );

  server.tool(
    "get_douyin_home_feed",
    "The recommended home feed. 1 credit.",
    {
      count: z.number().int().min(1).max(20).optional(),
      refresh_index: z.number().int().min(0).optional(),
    },
    post("home-feed"),
  );

  server.tool(
    "get_douyin_live_room",
    "Live room detail by web_rid: title, status, viewer count, stream URLs and anchor. 1 credit.",
    {
      web_rid: z.string().min(1).optional()
        .describe("Live room web_rid, the number in live.douyin.com/<web_rid>"),
      live_room_url: z.string().optional()
        .describe("Full live room URL"),
      danmaku_type: z.string().optional()
        .describe("Deprecated and ignored. Live chat (danmaku) is no longer available."),
    },
    post("live/room"),
  );

  server.tool(
    "get_douyin_music",
    "Details for a sound. 1 credit.",
    {
      music_id: z.string().min(1)
        .describe("Music id"),
    },
    post("music"),
  );

  server.tool(
    "get_douyin_music_videos",
    "Videos using a sound. 1 credit.",
    {
      music_id: z.string().min(1),
      cursor: z.number().int().min(0).optional(),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("music/videos"),
  );

  server.tool(
    "get_douyin_related",
    "Videos recommended alongside a given video. 1 credit.",
    {
      aweme_id: z.string().min(1),
      count: z.number().int().min(1).max(50).optional(),
      refresh_index: z.number().int().min(0).optional(),
    },
    post("related"),
  );

  server.tool(
    "get_douyin_resolve_user_id",
    "Extract a user sec_user_id from a Douyin URL. 1 credit.",
    {
      url: z.string()
        .describe("A Douyin URL"),
    },
    post("resolve/user-id"),
  );

  server.tool(
    "get_douyin_resolve_video_id",
    "Extract a video id from a Douyin URL. 1 credit.",
    {
      url: z.string()
        .describe("A Douyin URL"),
    },
    post("resolve/video-id"),
  );

  server.tool(
    "search_douyin",
    "General keyword search. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
      offset: z.number().int().min(0).optional()
        .describe("Pagination offset from a previous response"),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, from 1"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response"),
      search_id: z.string().optional()
        .describe("Search id from a previous response, for pagination"),
    },
    post("search"),
  );

  server.tool(
    "search_douyin_hashtags",
    "Search hashtags by keyword. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
      offset: z.number().int().min(0).optional()
        .describe("Pagination offset from a previous response"),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, from 1"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response"),
      search_id: z.string().optional()
        .describe("Search id from a previous response, for pagination"),
    },
    post("search/hashtags"),
  );

  server.tool(
    "search_douyin_live",
    "Find live rooms by creator nickname or Douyin ID. Each result is an account with is_live, room_id and stream title; offline accounts have room_id null. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Creator nickname or Douyin ID"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response (0 or omitted for the first page)"),
    },
    post("search/live"),
  );

  server.tool(
    "search_douyin_music",
    "Search sounds by keyword. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
      offset: z.number().int().min(0).optional()
        .describe("Pagination offset from a previous response"),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, from 1"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response"),
      search_id: z.string().optional()
        .describe("Search id from a previous response, for pagination"),
    },
    post("search/music"),
  );

  server.tool(
    "search_douyin_users",
    "Search users by keyword. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
      offset: z.number().int().min(0).optional()
        .describe("Pagination offset from a previous response"),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, from 1"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response"),
      search_id: z.string().optional()
        .describe("Search id from a previous response, for pagination"),
    },
    post("search/users"),
  );

  server.tool(
    "search_douyin_videos",
    "Search videos by keyword. 10 credits.",
    {
      keyword: z.string().min(1).max(200)
        .describe("Search keyword"),
      offset: z.number().int().min(0).optional()
        .describe("Pagination offset from a previous response"),
      page: z.number().int().min(1).max(200).optional()
        .describe("Page number, from 1"),
      cursor: z.number().int().min(0).optional()
        .describe("Pagination cursor from a previous response"),
      search_id: z.string().optional()
        .describe("Search id from a previous response, for pagination"),
    },
    post("search/videos"),
  );

  server.tool(
    "get_douyin_trending",
    "The current hot search board. 1 credit.",
    {
    },
    post("trending"),
  );

  server.tool(
    "get_douyin_user_followers",
    "A user's followers. 1 credit.",
    {
      sec_user_id: z.string().min(1),
      max_time: z.string().optional()
        .describe("Pagination timestamp from a previous response"),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("user/followers"),
  );

  server.tool(
    "get_douyin_user_following",
    "Accounts a user follows. 1 credit.",
    {
      sec_user_id: z.string().min(1),
      max_time: z.string().optional()
        .describe("Pagination timestamp from a previous response"),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("user/following"),
  );

  server.tool(
    "get_douyin_user_likes",
    "A user's publicly liked videos. 1 credit.",
    {
      sec_user_id: z.string().min(1),
      max_cursor: z.string().optional()
        .describe("Pagination cursor from a previous response"),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("user/likes"),
  );

  server.tool(
    "get_douyin_user_live",
    "A user's current live stream. 1 credit.",
    {
      sec_uid: z.string().min(1),
    },
    post("user/live"),
  );

  server.tool(
    "get_douyin_user_posts",
    "A user's published videos. 1 credit.",
    {
      sec_user_id: z.string().min(1),
      max_cursor: z.string().optional()
        .describe("Pagination cursor from a previous response"),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_douyin_user_profile",
    "Profile details for a user. 1 credit.",
    {
      sec_user_id: z.string().min(1)
        .describe("User sec_user_id"),
    },
    post("user/profile"),
  );

  server.tool(
    "get_douyin_video",
    "Full detail for a single video by id. 1 credit.",
    {
      aweme_id: z.string().min(1)
        .describe("Video id"),
    },
    post("video"),
  );

  server.tool(
    "get_douyin_video_by_share_url",
    "Resolve a share link to its video detail. 1 credit.",
    {
      share_url: z.string()
        .describe("A douyin.com or v.douyin.com share link"),
    },
    post("video/by-share-url"),
  );

  server.tool(
    "get_douyin_video_comment_replies",
    "Replies under a comment. 1 credit.",
    {
      aweme_id: z.string().min(1),
      comment_id: z.string().min(1),
      cursor: z.number().int().min(0).optional(),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("video/comment-replies"),
  );

  server.tool(
    "get_douyin_video_comments",
    "Top-level comments on a video. 1 credit.",
    {
      aweme_id: z.string().min(1),
      cursor: z.number().int().min(0).optional(),
      count: z.number().int().min(1).max(50).optional(),
    },
    post("video/comments"),
  );

  server.tool(
    "get_douyin_video_statistics",
    "Play, like, share and download counts for one or more videos. 1 credit.",
    {
      aweme_ids: z.string().min(1)
        .describe("One or more video ids, comma separated"),
    },
    post("video/statistics"),
  );
}
