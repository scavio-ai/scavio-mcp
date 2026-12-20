import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror the API's own request schemas for /api/v1/facebook/*: 11 endpoints. No zod `.default()`: the MCP SDK
// would post it on every call.

export function registerFacebookTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/facebook/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_facebook_event",
    "A public event: name, description, start and end time, location, host, going and interested counts, and cover photo. Accepts an event URL or event id. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("event"),
  );

  server.tool(
    "get_facebook_group",
    "A public group's profile: id, name, visibility, member count, description and privacy. Private groups are reported as unavailable. Accepts a group URL or group id. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("group"),
  );

  server.tool(
    "get_facebook_group_posts",
    "The top posts in a public group: author, text, timestamp, reactions, comment and share counts, media and permalink. Returns the current top posts, not the full feed. Accepts a group URL or group id. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("group/posts"),
  );

  server.tool(
    "get_facebook_hashtag",
    "The top public posts for a hashtag: author, text, timestamp, reactions, media and permalink. 1 credit.",
    {
      tag: z.string().min(1).max(100)
        .describe("A hashtag name, with or without the leading #."),
    },
    post("hashtag"),
  );

  server.tool(
    "get_facebook_post",
    "Full detail for one post: author, text, timestamp, reaction total and breakdown by type, comment and share counts, top visible comments, media (image or downloadable video), and permalink. Accepts a post permalink URL. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("post"),
  );

  server.tool(
    "get_facebook_post_comments",
    "The top visible comments on a post: comment id, author, text, reaction count and time. Returns the top comments, not the full comment thread or nested replies. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("post/comments"),
  );

  server.tool(
    "get_facebook_profile",
    "A page or public profile: name, category, verified flag, likes, followers, talking-about and were-here counts, bio, and (where the page published them) website, phone, email, address, hours, price range, services, aggregate rating, screenname, creation date, profile picture and cover photo. Accepts a page URL or page id. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("profile"),
  );

  server.tool(
    "get_facebook_profile_photos",
    "A page's photo grid: photo id, image URL and accessibility caption. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("profile/photos"),
  );

  server.tool(
    "get_facebook_profile_posts",
    "The most recent top posts on a page: text, timestamp, reaction total and breakdown by type, comment and share counts, attached media and permalink. Returns the current top posts, not the full historical feed. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("profile/posts"),
  );

  server.tool(
    "get_facebook_profile_reels",
    "A page's reels: id, url, downloadable video URLs, thumbnail, duration, play count and owner id. Returns roughly a dozen reels in one call. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("profile/reels"),
  );

  server.tool(
    "get_facebook_reel",
    "One reel, video or watch item: id, title, description, downloadable HD and SD video URLs, thumbnail, duration, view and play counts, reactions, comments, shares, owner and permalink. The video URLs are directly downloadable and are signed with a short expiry. 1 credit.",
    {
      url: z.string().min(1).max(2048)
        .describe("A Facebook URL for the requested surface (a page, profile, post, reel, group, or event)."),
    },
    post("reel"),
  );
}
