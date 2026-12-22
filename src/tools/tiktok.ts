import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

/** Result lists of the v2 endpoints that `count` caps in the MCP output. */
const TT_LISTS = ["videos", "comments", "replies", "users", "sounds"];
/** Video lists: the author's avatar link comes with every row and is left out. */
const TT_VIDEOS = { listKeys: TT_LISTS, dropKeys: ["avatar_url"] };

const numericId = () => z.string().regex(/^\d{1,25}$/, "must be a numeric id");
const secUserId = () => z.string().regex(/^[A-Za-z0-9_=-]{20,150}$/, "must be a sec_user_id")
  .describe("sec_user_id from search_tiktok_users or get_tiktok_user_playlists.");
const username = () => z.string().trim().regex(/^@*[A-Za-z0-9._]{1,50}$/, "must be a TikTok username")
  .describe("TikTok username, with or without the @, e.g. 'mrbeast'.");

export function registerTiktokTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/tiktok/");

  server.tool(
    "get_tiktok_profile",
    "Get a TikTok account by username: name, bio, link in bio, follower, following, like and video counts, verified and private flags, creation date. sec_user_id is null here: search_tiktok_users returns it. 1 credit.",
    {
      username: username(),
    },
    v2("profile"),
  );

  server.tool(
    "get_tiktok_user_posts",
    "List a TikTok account's videos by username, about 30 per page, newest or most popular first. Only the newest order has further pages. 1 credit per page.",
    {
      username: username(),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max videos shown to you (default: the whole page). The next page starts after the whole page."),
      sort_type: z.enum(["0", "1"]).optional().describe("'0' = latest (default), '1' = popular."),
    },
    v2("user/posts", TT_VIDEOS),
  );

  server.tool(
    "get_tiktok_video",
    "Get one TikTok video: description, time, duration, view, like, comment, share and save counts, hashtags, sound, play link and author. 1 credit.",
    {
      video_id: z.string().min(1).describe("TikTok video id."),
    },
    v2("video"),
  );

  server.tool(
    "get_tiktok_video_comments",
    "Get comments on a TikTok video, up to 20 per page, with text, time, likes, reply count and author. 1 credit per page.",
    {
      video_id: z.string().min(1).describe("TikTok video id."),
      cursor: cursor(),
      count: z.number().int().min(1).max(50).optional().describe("Max comments shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("video/comments", { listKeys: TT_LISTS }),
  );

  server.tool(
    "get_tiktok_comment_replies",
    "Get replies to a TikTok comment, up to 20 per page. 1 credit per page.",
    {
      video_id: z.string().min(1).describe("TikTok video id."),
      comment_id: z.string().min(1).describe("comment_id from get_tiktok_video_comments."),
      cursor: cursor(),
      count: z.number().int().min(1).max(50).optional().describe("Max replies shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("video/comments/replies", { listKeys: TT_LISTS }),
  );

  server.tool(
    "search_tiktok_videos",
    "Search TikTok videos by keyword, about 10 to 20 per page, in TikTok's order: there is no sort or date filter. 1 credit per page.",
    {
      keyword: z.string().min(1).max(500).describe("Search words, e.g. 'fitness'."),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max videos shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("search/videos", TT_VIDEOS),
  );

  server.tool(
    "search_tiktok_users",
    "Search TikTok accounts by keyword, 10 to 20 per page, with sec_user_id, bio and counts. 1 credit per page.",
    {
      keyword: z.string().min(1).max(500).describe("Search words, e.g. 'cooking'."),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max accounts shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("search/users", { listKeys: TT_LISTS }),
  );

  server.tool(
    "get_tiktok_hashtag",
    "Get a TikTok hashtag by name or id: description, video count and view count. 1 credit.",
    {
      hashtag_name: z.string().min(1).optional().describe("Hashtag, with or without #, e.g. 'fyp'. Either this or hashtag_id."),
      hashtag_id: z.string().min(1).optional().describe("Numeric hashtag id."),
    },
    v2("hashtag"),
  );

  server.tool(
    "get_tiktok_hashtag_videos",
    "Get about 10 videos for a TikTok hashtag, by name or id. One page only. 1 credit.",
    {
      hashtag_name: z.string().min(1).optional().describe("Hashtag, with or without #. Faster than hashtag_id."),
      hashtag_id: z.string().min(1).optional().describe("hashtag_id from get_tiktok_hashtag."),
    },
    v2("hashtag/videos", TT_VIDEOS),
  );

  server.tool(
    "get_tiktok_user_followers",
    `Get a TikTok user's followers. Pass both page_token and min_time together for next page. 1 credit.`,
    {
      sec_user_id: z.string()
        .describe("sec_user_id from search_tiktok_users or get_tiktok_user_playlists."),
      count: z.number().int().min(1).max(20).default(20)
        .describe("Max results returned."),
      page_token: z.string().optional()
        .describe("From previous response."),
      min_time: z.number().optional()
        .describe("From previous response, must accompany page_token."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/tiktok/user/followers", params);
        return trimResponse(data, { platform: "tiktok", limit: params.count, listKeys: ["followers"] });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_tiktok_user_followings",
    "Get the accounts a TikTok user follows, up to 20 per page, with bio and counts. 1 credit per page.",
    {
      username: username().optional(),
      sec_user_id: secUserId().optional(),
      page_token: z.string().min(1).optional().describe("next_cursor from the previous response, sent with the same inputs within 24 hours."),
    },
    v2("user/followings"),
  );

  // The endpoints without a v2 twin. They return TikTok's raw payload: large numeric ids lose precision
  // as JSON numbers, so the texts name the string forms (id_str, sec_uid). No zod `.default()`: it would be posted.

  const depth = (path: string, listKeys: string[] = [], dropKeys: string[] = []) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/tiktok/${path}`, params);
      const limit = typeof params.count === "number" ? params.count : undefined;
      return trimResponse(data, { platform: "tiktok", limit, listKeys, dropKeys });
    } catch (err) {
      return handleApiError(err);
    }
  };


  server.tool(
    "get_tiktok_trending_searches",
    `Get the search terms trending on TikTok right now (data.trending_search_words, about 90 per call). US-weighted, no region filter. 1 credit.`,
    {},
    depth("trending/searches"),
  );

  server.tool(
    "get_tiktok_trending_videos",
    `Get a sample of videos trending on TikTok now (data.itemList) with author, stats, sound and hashtags. Each call returns about 6 videos whatever count is set (up to 15); call again for a fresh sample. No region filter. 1 credit.`,
    {
      count: z.number().min(1).max(15).optional()
        .describe("Requested videos, 1-15 (default 15). About 6 come back per call."),
    },
    depth("trending/videos", ["itemList"]),
  );

  server.tool(
    "get_tiktok_search_suggestions",
    "Get the related searches TikTok shows for a keyword. Long-tail keywords can return none. 1 credit.",
    {
      keyword: z.string().min(1).max(500).describe("Search words, e.g. 'cooking'."),
    },
    v2("search/suggestions"),
  );

  server.tool(
    "get_tiktok_music",
    "Get a TikTok sound by id: title, artist, album, duration, how many videos use it, original and commercial flags, play link and cover. 1 credit.",
    {
      music_id: numericId().describe("The sound's numeric id: music_id from search_tiktok_music, get_tiktok_music_chart or a video."),
    },
    v2("music"),
  );

  server.tool(
    "get_tiktok_music_videos",
    "List videos that use a TikTok sound, up to 20 per page. A short page is not the last one: has_more says when it is. 1 credit per page.",
    {
      music_id: numericId().describe("The sound's numeric id."),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max videos shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("music/videos", TT_VIDEOS),
  );

  server.tool(
    "search_tiktok_music",
    "Search TikTok sounds by song, artist or sound name: title, artist, album, duration, usage count, release date and play link. 1 credit per page.",
    {
      keyword: z.string().min(1).max(500).describe("Search words, e.g. 'taylor swift'."),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max sounds shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("search/music", { listKeys: TT_LISTS }),
  );

  server.tool(
    "get_tiktok_music_chart",
    "Get the top 10 of TikTok's Top 50 or Viral 50 sound chart, with rank and sound details. One global chart, no further pages. 1 credit.",
    {
      chart: z.enum(["top", "viral"]).optional().describe("'top' = Top 50 (default), 'viral' = Viral 50."),
    },
    v2("music/chart"),
  );

  server.tool(
    "get_tiktok_user_similar",
    `Get creators similar to a TikTok user (data.users, about 30 per page) with follower, following, video and like counts, bio and verification. Paginate with data.next_page_token/has_more. 1 credit.`,
    {
      sec_user_id: secUserId(),
      page_token: z.string().max(200).optional()
        .describe("data.next_page_token from the previous response."),
    },
    depth("user/similar"),
  );

  server.tool(
    "get_tiktok_user_playlists",
    "List a TikTok account's playlists, up to 30 per page: playlist_id, title, video count and cover. Accounts without playlists return an empty list. 1 credit per page.",
    {
      username: username().optional(),
      sec_user_id: secUserId().optional(),
      cursor: cursor(),
    },
    v2("user/playlists"),
  );

  server.tool(
    "get_tiktok_playlist_videos",
    "List the videos in a TikTok playlist, in its order, up to 30 per page. Deleted or private videos are left out. 1 credit per page.",
    {
      playlist_id: numericId().describe("playlist_id from get_tiktok_user_playlists."),
      cursor: cursor(),
      count: z.number().int().min(1).max(30).optional().describe("Max videos shown to you (default: the whole page). The next page starts after the whole page."),
    },
    v2("playlist/videos", TT_VIDEOS),
  );

  server.tool(
    "get_tiktok_user_live",
    "Check whether a TikTok account is live now (is_live). When it is: title, start time, current, peak and total viewers, likes and stream link. An account that has never gone live, or does not exist, is not found. 1 credit.",
    {
      username: username(),
    },
    v2("user/live"),
  );

  server.tool(
    "get_tiktok_user_region",
    `Get the region a TikTok account is registered in (ISO country code, not the creator's nationality), plus user_id and sec_user_id. An unknown username is a 404 and not billed. 1 credit.`,
    {
      username: username(),
    },
    depth("user/region"),
  );

  server.tool(
    "get_tiktok_ad",
    "Get full detail for a single TikTok ad by its id: title, brand, objective, engagement, the countries it ran in, its landing page and playable creative. 1 credit.",
    {
      ad_id: z.string()
        .describe("The ad's numeric id, as carried by every search result."),
    },
    async (params) => {
      try {
        return trimResponse(await getClient().post("/api/v1/tiktok/ads/detail", params));
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "search_tiktok_ads",
    "Search ads running on TikTok by keyword, industry and country. Returns each ad's title, brand, objective, click-through rate, likes and cover, with pagination. Provide a keyword or an industry. 1 credit.",
    {
      keyword: z.string().min(1).max(200).optional()
        .describe("Keyword to match ad copy and creative by."),
      industry: z.string().min(1).max(100).optional()
        .describe("Restrict results to a single industry."),
      country: z.string().optional()
        .describe("Two-letter country the ad ran in (defaults to US)."),
      objective: z.string().max(100).optional()
        .describe("Restrict to ads with a given campaign objective."),
      ad_format: z.string().max(50).optional()
        .describe("Restrict to a given ad format."),
      period: z.union([z.union([z.literal(7)]), z.union([z.literal(30)]), z.union([z.literal(180)])]).optional()
        .describe("Lookback window in days (7, 30 or 180; defaults to 180)."),
      order_by: z.string().max(50).optional()
        .describe("Result ordering."),
      page: z.number().int().min(1).max(100).optional()
        .describe("Page number"),
      limit: z.number().int().min(1).max(50).optional()
        .describe("Results per page"),
    },
    async (params) => {
      try {
        return trimResponse(await getClient().post("/api/v1/tiktok/ads/search", params));
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_tiktok_top_ads",
    "Get the top ads on TikTok in one country over 7, 30 or 180 days, about 20 per page: title, brand, industry, objective, budget level, click-through rank, likes, cover and video link. There is no industry filter. 1 credit per page.",
    {
      country: z.enum(["AE", "AR", "AU", "BR", "CA", "CO", "DE", "ES", "FR", "GB", "ID", "IT", "JP", "KR", "MX", "MY", "NL", "PH", "PK", "RO", "SA", "SE", "SG", "TH", "TR", "US", "VN", "ZA"]).optional().describe("Two-letter country the ads ran in. Default US."),
      period: z.union([z.literal(7), z.literal(30), z.literal(180)]).optional().describe("Days to rank over: 7, 30 (default) or 180."),
      cursor: cursor(),
    },
    v2("ads/top", { dropKeys: ["video_urls"] }),
  );

  server.tool(
    "get_tiktok_video_transcript",
    "Get the spoken words of a TikTok video as timed segments and full text, in the language it was spoken. has_transcript is false for videos without captions (music, dance or muted clips). 1 credit.",
    {
      video_id: z.string().min(1).optional().describe("TikTok video id. Either this or url."),
      url: z.string().min(1).max(2000).optional().describe("A TikTok video link, instead of video_id."),
    },
    v2("video/transcript"),
  );
}
