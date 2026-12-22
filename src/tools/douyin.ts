import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// No zod `.default()`: the MCP SDK would post it on every call.

export function registerDouyinTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/douyin/");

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
    "Douyin's recommended home feed, about 10 videos a page. 1 credit per page. Content is in Chinese.",
    {
      max_cursor: z.string().min(1).optional().describe("max_cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page."),
    },
    v2("home-feed"),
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
    "Details for a Douyin sound. 1 credit.",
    {
      music_id: z.string().min(1).describe("Sound id."),
    },
    v2("music"),
  );

  server.tool(
    "get_douyin_music_videos",
    "Videos using a Douyin sound. 1 credit per page. Content is in Chinese.",
    {
      music_id: z.string().min(1).describe("Sound id."),
      cursor: z.string().min(1).optional().describe("max_cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page."),
    },
    v2("music/videos"),
  );

  server.tool(
    "get_douyin_related",
    "Videos Douyin recommends beside a video. 1 credit. Content is in Chinese.",
    {
      aweme_id: z.string().min(1).describe("Video id."),
      count: z.number().int().min(1).max(50).optional().describe("Most videos to return."),
    },
    v2("related"),
  );

  server.tool(
    "get_douyin_resolve_user_id",
    "Get an account's sec_user_id from a Douyin profile link. 1 credit.",
    {
      url: z.string().min(1).describe("A Douyin profile link, full or v.douyin.com short link."),
    },
    v2("resolve/user-id"),
  );

  server.tool(
    "get_douyin_resolve_video_id",
    "Get a video id from a Douyin video link. 1 credit.",
    {
      url: z.string().min(1).describe("A Douyin video link, full or v.douyin.com short link."),
    },
    v2("resolve/video-id"),
  );

  server.tool(
    "search_douyin",
    "Search Douyin by keyword: videos with author, counts, sound and hashtags. 10 credits per page; nothing found is free. Content is in Chinese.",
    {
      keyword: z.string().min(1).max(200).describe("Search words. Chinese keywords work best."),
      cursor: z.string().min(1).optional().describe("cursor from the previous response, sent with the same inputs within 1 hour. Leave out for the first page."),
    },
    v2("search"),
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
    "Search Douyin sounds by keyword. 10 credits per page; nothing found is free. Content is in Chinese.",
    {
      keyword: z.string().min(1).max(200).describe("Search words. Chinese keywords work best."),
      cursor: z.string().min(1).optional().describe("cursor from the previous response, sent with the same inputs within 1 hour. Leave out for the first page."),
    },
    v2("search/music"),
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
    "Search Douyin videos by keyword. 10 credits per page; nothing found is free. Content is in Chinese.",
    {
      keyword: z.string().min(1).max(200).describe("Search words. Chinese keywords work best."),
      cursor: z.string().min(1).optional().describe("cursor from the previous response, sent with the same inputs within 1 hour. Leave out for the first page."),
    },
    v2("search/videos"),
  );

  server.tool(
    "get_douyin_trending",
    "The Douyin hot search board now. 1 credit. Content is in Chinese.",
    {},
    v2("trending"),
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
    "A Douyin account's videos, about 20 a page. 1 credit per page. Content is in Chinese.",
    {
      sec_user_id: z.string().min(1).describe("The account's sec_user_id, from get_douyin_resolve_user_id or an author's sec_uid."),
      max_cursor: z.string().min(1).optional().describe("max_cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page."),
    },
    v2("user/posts"),
  );

  server.tool(
    "get_douyin_user_profile",
    "A Douyin account's profile. 1 credit. Content is in Chinese.",
    {
      sec_user_id: z.string().min(1).describe("The account's sec_user_id, from get_douyin_resolve_user_id or an author's sec_uid."),
    },
    v2("user/profile"),
  );

  server.tool(
    "get_douyin_video",
    "One Douyin video by id. 1 credit. Content is in Chinese.",
    {
      aweme_id: z.string().min(1).describe("Video id."),
    },
    v2("video"),
  );

  server.tool(
    "get_douyin_video_by_share_url",
    "One Douyin video by share link. 1 credit. Content is in Chinese.",
    {
      share_url: z.string().min(1).describe("A douyin.com or v.douyin.com share link."),
    },
    v2("video/by-share-url"),
  );

  server.tool(
    "get_douyin_video_comment_replies",
    "Replies under a comment on a Douyin video, up to 20 a page. 1 credit per page. Content is in Chinese.",
    {
      aweme_id: z.string().min(1).describe("Video id."),
      comment_id: z.string().min(1).describe("Comment id from get_douyin_video_comments."),
      cursor: z.string().min(1).optional().describe("cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page."),
    },
    v2("video/comment-replies"),
  );

  server.tool(
    "get_douyin_video_comments",
    "Top-level comments on a Douyin video, up to 20 a page. 1 credit per page. Content is in Chinese.",
    {
      aweme_id: z.string().min(1).describe("Video id."),
      cursor: z.string().min(1).optional().describe("cursor from the previous response, sent with the same inputs within 24 hours. Leave out for the first page."),
    },
    v2("video/comments"),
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
