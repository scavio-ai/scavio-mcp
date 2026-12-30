import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// This is CHINA Kuaishou (kuaishou.com). Kwai international (kwai.com) is not
// served: a real kwai.com id returns an empty envelope and
// still bills, so the distinction goes in the description, not a comment.
const NOT_KWAI = "China kuaishou.com only, not Kwai international.";

const CURSOR_DESC =
  "data.pcursor from previous response (NOT next_cursor). 'no_more' = last page.";

const SEARCH_CURSOR_DESC =
  "data.pcursor (NOT next_cursor or recoPcursor). 'no_more' = last page.";

const KEYWORD_DESC =
  "Search keyword. Chinese keywords recommended (Chinese-language platform).";

export function registerKuaishouTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/kuaishou/");

  server.tool(
    "get_kuaishou_profile",
    `Get a Kuaishou creator profile. 10 credits (resolve_kuaishou_user is 1cr). ${NOT_KWAI}`,
    {
      user_id: z.string().min(1)
        .describe("User id (numeric or alphanumeric form both work)."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/profile", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_user_posts",
    "List a Kuaishou creator's videos, newest first, 20 per page and up to 90 in total: link, description, time, duration, view and like counts, cover, play link and author. Comment and share counts are in get_kuaishou_video only. Takes 10 to 40 seconds. 1 credit (2 from January 31, 2027) per page. China kuaishou.com only, not Kwai international.",
    {
      user_id: z.string().min(1).describe("User id: the 3x... id or the numeric id."),
      cursor: cursor(),
    },
    v2("user/posts"),
  );

  server.tool(
    "get_kuaishou_user_live",
    "Check whether a Kuaishou creator is live now (is_live), and whether it is a shopping stream. 1 credit. China kuaishou.com only, not Kwai international.",
    {
      user_id: z.string().regex(/^\d{3,20}$/, "must be the numeric Kuaishou user id").describe("Numeric user id, from search_kuaishou_users or get_kuaishou_trending."),
    },
    v2("user/live"),
  );

  server.tool(
    "resolve_kuaishou_user",
    `Resolve a Kuaishou share link to a user_id. kuaishou.com/v.kuaishou.com only (not kwai.com). 1 credit.`,
    {
      share_link: z.string().url()
        .describe("kuaishou.com or v.kuaishou.com URL. kwai.com not supported."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/user/resolve", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_video",
    "Get one Kuaishou video by photo_id or url: description, time, duration, view, like, comment and share counts, cover, play link (it expires) and author. 2 credits. China kuaishou.com only, not Kwai international.",
    {
      photo_id: z.string().min(1).optional().describe("Video id: 3x... (video_id in our lists) or numeric. Either this or url."),
      url: z.string().url().optional().describe("kuaishou.com video link, instead of photo_id."),
    },
    v2("video"),
  );

  server.tool(
    "get_kuaishou_video_comments",
    `Get comments on a Kuaishou video. Check data.subCommentsMap first (free pre-loaded replies) before calling get_kuaishou_comment_replies. 1 credit/page. ${NOT_KWAI}`,
    {
      photo_id: z.string().min(1)
        .describe("Photo id (no URL form). Use video_id from the other Kuaishou tools."),
      cursor: z.string().optional()
        .describe(CURSOR_DESC),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/video/comments", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_comment_replies",
    `Get replies to a Kuaishou comment. Wrong root_comment_id silently returns empty (still billed). Only call when subCommentCount > 0. 1 credit/page. ${NOT_KWAI}`,
    {
      photo_id: z.string().min(1)
        .describe("Photo id from the same video_comments response."),
      root_comment_id: z.string().min(1)
        .describe("comment_id from rootComments[]. Must match photo_id's video."),
      cursor: z.string().optional()
        .describe(CURSOR_DESC),
      count: z.number().int().min(1).max(50).optional()
        .describe("Replies per page, 1-50."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/video/sub-comments", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_videos_batch",
    `Batch lookup up to 20 Kuaishou videos. 40 CREDITS FLAT regardless of count (get_kuaishou_video is 2cr each, cheaper below ~20). Missing ids silently omitted. Match on originalPhotoId not rounded photo_id. ${NOT_KWAI}`,
    {
      photo_ids: z.array(z.string().min(1)).min(1).max(20)
        .describe("1-20 photo ids (numeric form). >20 rejected."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/videos/batch", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "search_kuaishou",
    "Search Kuaishou videos by keyword, up to 20 per page: link, description, time, duration, view and like counts, cover, play link and author. Comment and share counts are in get_kuaishou_video only. It returns no accounts or live streams. 10 credits per page; nothing found is free. China kuaishou.com only, not Kwai international.",
    {
      keyword: z.string().min(1).max(200).describe(KEYWORD_DESC),
      cursor: cursor(),
    },
    v2("search"),
  );

  server.tool(
    "search_kuaishou_videos",
    "Search Kuaishou videos by keyword, up to 20 per page: link, description, time, duration, view and like counts, cover, play link and author. Comment and share counts are in get_kuaishou_video only. 10 credits per page; nothing found is free. China kuaishou.com only, not Kwai international.",
    {
      keyword: z.string().min(1).max(200).describe(KEYWORD_DESC),
      cursor: cursor(),
    },
    v2("search/videos"),
  );

  server.tool(
    "search_kuaishou_users",
    "Search Kuaishou creators by keyword, up to 30 per page: numeric user_id, name, bio, verified flag and follower count. 10 credits per page; nothing found is free. China kuaishou.com only, not Kwai international.",
    {
      keyword: z.string().min(1).max(200).describe(KEYWORD_DESC),
      cursor: cursor(),
    },
    v2("search/users"),
  );

  server.tool(
    "search_kuaishou_live",
    `Search Kuaishou live streams currently on air. Filter on itemType=6. Data is a snapshot (URLs expire when broadcast ends). likeCount/audienceCount are strings ("629.1k"), not ints. 10 credits/page (get_kuaishou_user_live is 1cr for a single user). ${NOT_KWAI}`,
    {
      keyword: z.string().min(1).max(200)
        .describe(KEYWORD_DESC),
      cursor: z.string().optional()
        .describe(SEARCH_CURSOR_DESC),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/search/live", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_tag_feed",
    `Get Kuaishou hashtag feed. Send tag WITHOUT '#'. Check tagInfo.name (near-miss resolves to different tag). No sort param. 1 credit/page. ${NOT_KWAI}`,
    {
      tag: z.string().min(1).max(200)
        .describe("Tag text without '#'. Chinese tags recommended."),
      cursor: z.string().optional()
        .describe(CURSOR_DESC),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/kuaishou/tag/feed", params);
        return trimResponse(data);
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_kuaishou_trending",
    "Get a Kuaishou leaderboard, about 50 rows: hot (topics with heat), live (streamers), shopping (selling streamers) or brand (brand accounts). 1 credit. China kuaishou.com only, not Kwai international.",
    {
      board: z.enum(["hot", "live", "shopping", "brand"]).optional().describe("Which leaderboard. Default hot."),
    },
    v2("trending"),
  );
}
