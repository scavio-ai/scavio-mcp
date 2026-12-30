import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, oneOf, postTo } from "../lib/endpoint.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";
import { registerInstagramTools as registerInstagramV1Tools } from "./v1/instagram.js";

/** Result lists that `count` caps in the MCP output, v2 names first; the rest belong to the endpoints still on v1. */
const IG_LISTS = ["posts", "users", "items", "edges"];
/** Signed links that repeat what is kept: avatars of every author, a second copy of the video, its sound alone. */
const IG_DROP = ["avatar_url", "video_hd_url", "audio_url"];

export function registerInstagramTools(server: McpServer, getClient: () => ScavioClient) {
  const v2 = postTo(getClient, "/api/v2/instagram/");
  const v1 = oneOf(registerInstagramV1Tools, server, getClient);

  server.tool(
    "get_instagram_profile",
    "Get an Instagram account: name, bio, links, follower, following and post counts, verified, private and business flags, and user_id. 1 credit.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
    },
    // Whole posts, 40 KB of them: get_instagram_user_posts is the tool for that.
    v2("profile", { dropKeys: ["recent_posts"] }),
  );

  server.tool(
    "get_instagram_user_posts",
    "List an Instagram account's posts, newest first, about 30 per page: caption, counts, media links, carousel items, music and location. 2 credits per page.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
      count: z.number().int().min(1).max(50).default(12).describe("Max posts shown to you (default 12). A page holds about 30, and the next page starts after all of them: raise count to see the whole page."),
      cursor: cursor(),
    },
    v2("user/posts", { listKeys: IG_LISTS, dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_user_reels",
    "List an Instagram account's Reels, 12 per page: caption, plays, likes, comments, duration and video link. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
      cursor: cursor(),
    },
    v2("user/reels", { dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_user_tagged",
    `List posts an Instagram user is tagged in. Paginate with next_max_id. 1 credit (2 the first time a username is looked up).`,
    {
      username: z.string().optional()
        .describe("Handle without @."),
      user_id: z.string().optional()
        .describe("Numeric user ID."),
      count: z.number().int().min(1).max(50).default(12)
        .describe("Max posts returned."),
      cursor: z.string().optional()
        .describe("next_max_id from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/user/tagged", params);
        return trimResponse(data, { platform: "instagram", limit: params.count, listKeys: IG_LISTS });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_instagram_user_stories",
    "Get an Instagram account's stories that are live now, with media links. 2 credits.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
    },
    v2("user/stories", { dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_post",
    "Get one Instagram post or reel by url, shortcode or media_id: caption, counts, media links, hashtags, author and top comments. 2 credits.",
    {
      url: z.string().min(1).optional().describe("Post or reel link."),
      media_id: z.string().min(1).optional().describe("Numeric media id: the id of a listed post."),
      shortcode: z.string().min(1).optional().describe("Post shortcode, e.g. 'DUajw4YkorV'."),
    },
    v2("post", { dropKeys: ["audio_url"] }),
  );

  server.tool(
    "get_instagram_post_comments",
    "Get comments on an Instagram post or reel by shortcode or url: text, likes, reply count, time and author. 2 credits per page.",
    {
      shortcode: z.string().min(1).optional().describe("Post shortcode, e.g. 'DUajw4YkorV'."),
      url: z.string().min(1).optional().describe("Post or reel link."),
      cursor: cursor(),
    },
    v2("post/comments", { dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_comment_replies",
    "Get replies to an Instagram comment. Needs comment_id plus the post's media_id, url or shortcode. 2 credits per page.",
    {
      comment_id: z.string().min(1).describe("id of a comment from get_instagram_post_comments."),
      media_id: z.string().min(1).optional().describe("Numeric media id: the post's id."),
      url: z.string().min(1).optional().describe("Post or reel link."),
      shortcode: z.string().min(1).optional().describe("Post shortcode, e.g. 'DUajw4YkorV'."),
      cursor: cursor(),
    },
    v2("post/comments/replies", { dropKeys: IG_DROP }),
  );

  server.tool(
    "search_instagram_users",
    `Search Instagram users by keyword. 2 credits; a request with a cursor (rank_token, next page) costs 8.`,
    {
      keyword: z.string().min(1).max(500)
        .describe("Search query."),
      cursor: z.string().optional()
        .describe("rank_token from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/search/users", params);
        return trimResponse(data, { platform: "instagram" });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  v1("search_instagram_hashtags");

  server.tool(
    "get_instagram_user_followers",
    "Get accounts that follow an Instagram account. Instagram shows only part of a large follower list. 2 credits per page.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
      count: z.number().int().min(1).max(100).default(50).describe("Max accounts shown to you (default 50). A page holds about 50, and the next page starts after all of them: raise count to see the whole page."),
      cursor: cursor(),
    },
    v2("user/followers", { listKeys: IG_LISTS, dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_user_followings",
    "Get accounts an Instagram account follows, about 50 per page. 2 credits per page.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
      count: z.number().int().min(1).max(100).default(50).describe("Max accounts shown to you (default 50). A page holds about 50, and the next page starts after all of them: raise count to see the whole page."),
      cursor: cursor(),
    },
    v2("user/followings", { listKeys: IG_LISTS, dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_user_highlights",
    "List an Instagram account's story highlights: id, title, cover and link. 2 credits.",
    {
      username: z.string().min(1).optional().describe("Instagram username, with or without @, or a profile link. Either this or user_id."),
      user_id: z.string().min(1).optional().describe("Numeric Instagram user id, instead of username."),
    },
    v2("user/highlights", { dropKeys: IG_DROP }),
  );

  server.tool(
    "get_instagram_highlight_stories",
    "Get every story saved in one Instagram highlight, with media links, posting time and duration. 2 credits.",
    {
      highlight_id: z.string().regex(/^(highlight:)?\d{5,25}$/, "highlight_id must be an id from get_instagram_user_highlights").describe("Highlight id from get_instagram_user_highlights, with or without the highlight: prefix."),
    },
    v2("highlight/stories", { dropKeys: IG_DROP }),
  );

  server.tool(
    "search_instagram_reels",
    `Search Instagram Reels by keyword: caption, author, play/like/comment counts and video URL. Paginate with pagination_token. 2 credits per page.`,
    {
      keyword: z.string().min(1).max(500)
        .describe("Search query, e.g. 'latte art'."),
      cursor: z.string().optional()
        .describe("pagination_token from previous response."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/search/reels", params);
        return trimResponse(data, { platform: "instagram" });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "search_instagram_music",
    `Search Instagram audio tracks by song or artist: title, artist, duration and the id get_instagram_music_posts takes. 2 credits.`,
    {
      keyword: z.string().min(1).max(500)
        .describe("Song or artist, e.g. 'espresso'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/search/music", params);
        return trimResponse(data, { platform: "instagram" });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_instagram_music_posts",
    "List the Reels that use an Instagram audio track, 12 per page, plus the track's title, artist and total reel count. 1 credit per page.",
    {
      music_id: z.string().regex(/^\d{5,25}$/, "music_id must be numeric").describe("Audio id: the number in instagram.com/reels/audio/<id>/, or music.audio_id of a post."),
      cursor: cursor(),
    },
    v2("music/posts", { dropKeys: IG_DROP }),
  );

  server.tool(
    "search_instagram_locations",
    `Search Instagram places by name: location id, name, address, city and coordinates. 2 credits.`,
    {
      keyword: z.string().min(1).max(500)
        .describe("Place name, e.g. 'eiffel tower'."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/search/locations", params);
        return trimResponse(data, { platform: "instagram" });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_instagram_user_similar",
    `Get accounts similar to an Instagram user. Available for most creator accounts; some brand accounts return none. 2 credits.`,
    {
      username: z.string().optional()
        .describe("Handle without @."),
      user_id: z.string().optional()
        .describe("Numeric user ID."),
    },
    async (params) => {
      try {
        const data = await getClient().post("/api/v1/instagram/user/similar", params);
        return trimResponse(data, { platform: "instagram" });
      } catch (err) {
        return handleApiError(err);
      }
    },
  );

  server.tool(
    "get_instagram_post_likers",
    "Get accounts that liked an Instagram post (Instagram shows about 100) and its total like count. Provide shortcode or url. 2 credits per page.",
    {
      shortcode: z.string().min(1).optional().describe("Post shortcode, e.g. 'DUajw4YkorV'."),
      url: z.string().min(1).optional().describe("Post or reel link."),
      cursor: cursor(),
    },
    v2("post/likers", { dropKeys: IG_DROP }),
  );
}
