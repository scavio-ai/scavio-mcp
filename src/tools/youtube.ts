import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

export function registerYoutubeTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/youtube/");

  server.tool(
    "search_youtube",
    "Search YouTube videos, or channels with type channel, 20 per page. 2 credits per page.",
    {
      search: z.string().min(1).max(500).describe("Search words."),
      type: z.enum(["video", "channel"]).optional().describe("video (default) or channel."),
      sort_by: z.enum(["relevance", "date", "view_count", "rating"]).optional().describe("Order of the videos. Default relevance. Not with upload_date or type channel."),
      upload_date: z.enum(["last_hour", "today", "this_week", "this_month", "this_year"]).optional().describe("Only videos uploaded in this period. Not with sort_by or type channel."),
      cursor: cursor(),
    },
    v2("search"),
  );

  server.tool(
    "search_youtube_shorts",
    "Search YouTube Shorts. 2 credits per page.",
    {
      search: z.string().min(1).max(500).describe("Search words."),
      sort_by: z.enum(["relevance", "date", "view_count", "rating"]).optional().describe("Order of the Shorts. Default relevance."),
      cursor: cursor(),
    },
    v2("shorts"),
  );

  server.tool(
    "youtube_search_suggestions",
    "YouTube search autocomplete suggestions for a query. 1 credit.",
    {
      search: z.string().min(1).max(500).describe("Start of a search."),
      language: z.string().min(1).optional().describe("Language, e.g. 'en'."),
      region: z.string().min(1).optional().describe("Region, e.g. 'US'."),
    },
    v2("suggestions"),
  );

  server.tool(
    "get_youtube_video",
    "Get one YouTube video: title, channel, publish date, description, length and view count. 1 credit.",
    {
      video_id: z.string().min(1).describe("Video id or watch URL, e.g. 'dQw4w9WgXcQ'."),
    },
    v2("video"),
  );

  server.tool(
    "get_youtube_metadata",
    "Deprecated alias of get_youtube_video. 1 credit.",
    {
      video_id: z.string().min(1).describe("Video id or watch URL, e.g. 'dQw4w9WgXcQ'."),
    },
    v2("video"),
  );

  server.tool(
    "get_youtube_comments",
    "Get comments on a YouTube video. Each comment with replies has a reply_cursor for get_youtube_comment_replies. 1 credit per page.",
    {
      video_id: z.string().min(1).describe("Video id or watch URL, e.g. 'dQw4w9WgXcQ'."),
      cursor: cursor(),
    },
    v2("comments"),
  );

  server.tool(
    "get_youtube_comment_replies",
    "Get replies to a YouTube comment. 1 credit per page.",
    {
      video_id: z.string().min(1).describe("The video the comment is on; for a community post comment, the post id."),
      reply_cursor: z.string().min(1).describe("reply_cursor of the comment, from get_youtube_comments or get_youtube_community_post_comments."),
      cursor: cursor(),
    },
    v2("comments/replies"),
  );

  server.tool(
    "get_youtube_transcript",
    "Get a YouTube video's transcript. 5 credits; a video without one is free.",
    {
      video_id: z.string().min(1).describe("Video id or watch URL, e.g. 'dQw4w9WgXcQ'."),
      language: z.string().min(1).optional().describe("Caption language, default en."),
      format: z.enum(["text", "srt"]).optional().describe("'text' = plain (default), 'srt' = timed subtitles."),
    },
    v2("transcript"),
  );

  server.tool(
    "get_youtube_related",
    "Get about 20 videos related to a YouTube video. No further pages. 1 credit.",
    {
      video_id: z.string().min(1).describe("Video id or watch URL, e.g. 'dQw4w9WgXcQ'."),
    },
    v2("related"),
  );

  server.tool(
    "search_youtube_channels",
    "Search YouTube channels by name. 1 credit per page.",
    {
      search: z.string().min(1).max(500).describe("Search words."),
      cursor: cursor(),
    },
    v2("channel/search"),
  );

  server.tool(
    "get_youtube_channel",
    "Get a YouTube channel's profile. 1 credit.",
    {
      channel_id: z.string().min(1).describe("Channel id, @handle, or channel URL."),
    },
    v2("channel"),
  );

  server.tool(
    "get_youtube_channel_videos",
    "List a YouTube channel's uploaded videos, newest first, 100 per page. Shorts are in get_youtube_channel_shorts. 1 credit per page.",
    {
      channel_id: z.string().min(1).describe("Channel id, @handle, or channel URL."),
      cursor: cursor(),
    },
    v2("channel/videos"),
  );

  server.tool(
    "get_youtube_channel_shorts",
    "List a YouTube channel's newest Shorts: up to 40 by @handle, up to 20 by channel id. No further pages. 1 credit.",
    {
      channel_id: z.string().min(1).describe("Channel id, @handle, or channel URL."),
    },
    v2("channel/shorts"),
  );

  server.tool(
    "get_youtube_channel_community",
    "List a YouTube channel's community posts. 1 credit per page.",
    {
      channel_id: z.string().min(1).describe("Channel id, @handle, or channel URL."),
      cursor: cursor(),
    },
    v2("channel/community"),
  );

  server.tool(
    "resolve_youtube_channel",
    "Resolve a YouTube @handle or URL to its channel id. Other channel tools accept handles directly. 1 credit.",
    {
      channel: z.string().min(1).describe("@handle or channel URL."),
    },
    v2("channel/resolve"),
  );

  server.tool(
    "get_youtube_streams",
    `Get direct media stream URLs for a YouTube video. 3 credits.`,
    {
      video_id: z.string()
        .describe("Video ID or watch URL."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/youtube/streams", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_youtube_community_post",
    "Get one YouTube community post: text, author, likes, comment count, images, and comments_cursor for get_youtube_community_post_comments. 1 credit.",
    {
      post_id: z.string().min(1).max(300).describe("Community post id or post URL, e.g. 'Ugkx_PqHZYEoCCP7e8WIOrh-1HCvtKoFMzVp'."),
    },
    v2("community/post"),
  );

  server.tool(
    "get_youtube_community_post_comments",
    "Get comments on a YouTube community post, with likes, reply counts and author. 1 credit per page.",
    {
      post_id: z.string().min(1).max(300).describe("Community post id or post URL, e.g. 'Ugkx_PqHZYEoCCP7e8WIOrh-1HCvtKoFMzVp'."),
      cursor: z.string().min(1).optional().describe("next_cursor from the previous response, or comments_cursor from get_youtube_community_post, sent within 24 hours."),
    },
    v2("community/post/comments"),
  );
}
