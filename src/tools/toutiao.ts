import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Toutiao: 7 endpoints under /api/v1/toutiao/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerToutiaoTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/toutiao/");

  server.tool(
    "get_toutiao_profile",
    "A Toutiao account: name, bio, avatar, verification, location, and follower, following and like counts. 1 credit. Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("Profile link, account number, or the user_id of an author in another response. Example: https://www.toutiao.com/c/user/4377795668/"),
    },
    post("profile"),
  );

  server.tool(
    "get_toutiao_user_posts",
    "On Toutiao, an account's articles, videos and short posts, newest first, 20 a page, with read, play, like, comment and share counts. 1 credit per page. Content is in Chinese.",
    {
      user_id: z.string().min(1).describe("Profile link, account number, or the user_id of an author in another response. Example: https://www.toutiao.com/c/user/4377795668/"),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "search_toutiao_user_posts",
    "On Toutiao, posts of one account that match a keyword, 20 a page. 1 credit per page. Toutiao content is in Chinese, so Chinese keywords find the most. There is no search across the whole site.",
    {
      user_id: z.string().min(1).describe("Profile link with a token (https://www.toutiao.com/c/user/token/...), or the user_id of a video's author. An account number does not work here. Example: MS4wLjABAAAAP09LrX61xFpIWrgGdBDqkp-5om9Lans_kuIZ_ipAGRE."),
      keyword: z.string().min(1).describe("Search words."),
      cursor: cursor(),
    },
    post("user/search"),
  );

  server.tool(
    "get_toutiao_article",
    "One Toutiao article with its full text, author, region, and read, like, comment, share and impression counts. 1 credit. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article link, or its number. Example: https://www.toutiao.com/article/7722001522942362155/"),
    },
    post("article"),
  );

  server.tool(
    "get_toutiao_video",
    "One Toutiao video: title, duration, cover, a temporary video file link, author with follower count, and play, like, comment, share, save and impression counts. 1 credit. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Video link, or its number. Example: https://www.toutiao.com/video/7688643131876589618/"),
    },
    post("video"),
  );

  server.tool(
    "get_toutiao_post_comments",
    "Comments on a Toutiao article or video, 20 a page, with like and reply counts, author and location. 1 credit per page. Content is in Chinese.",
    {
      url: z.string().min(1).describe("Article or video link. Example: https://www.toutiao.com/video/7688643131876589618/"),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_toutiao_trending",
    "The Toutiao hot list now, about 50 topics in one call: title, link, rank, heat score, label and categories. 5 credits (10 from January 31, 2027). A pinned topic comes first and has no rank or score. Content is in Chinese.",
    {},
    post("trending"),
  );
}
