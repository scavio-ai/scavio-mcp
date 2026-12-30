import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Truth Social: 5 endpoints under /api/v1/truthsocial/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerTruthsocialTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/truthsocial/");

  server.tool(
    "get_truthsocial_profile",
    "A Truth Social account: name, bio, website, location, verification, follower, following and post counts, and when it joined. 1 credit (2 from January 31, 2027). Takes up to a minute.",
    {
      username: z.string().min(1).describe("Truth Social username, with or without @, or a profile link. Example: realDonaldTrump."),
    },
    post("profile"),
  );

  server.tool(
    "get_truthsocial_user_posts",
    "On Truth Social, an account's posts, newest first, 20 a page, with like, repost and reply counts, hashtags and media links. 1 credit (2 from January 31, 2027) per page.",
    {
      username: z.string().min(1).describe("Truth Social username, with or without @, or a profile link. Example: realDonaldTrump."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_truthsocial_user_replies",
    "On Truth Social, replies an account wrote, up to 20 a page, each with the id of the post it answers. 1 credit (2 from January 31, 2027) per page. These are not the replies other people left on its posts.",
    {
      username: z.string().min(1).describe("Truth Social username, with or without @, or a profile link. Example: realDonaldTrump."),
      cursor: cursor(),
    },
    post("user/replies"),
  );

  server.tool(
    "get_truthsocial_post",
    "On Truth Social, one post by link: text, author, like, repost and reply counts, hashtags and media links. 1 credit (2 from January 31, 2027).",
    {
      url: z.string().min(1).describe("Post link, as returned in url by get_truthsocial_user_posts. Example: https://truthsocial.com/@realDonaldTrump/117826655702262998"),
    },
    post("post"),
  );

  server.tool(
    "get_truthsocial_trending",
    "Posts trending on Truth Social now, 20 a page, with their authors and like, repost and reply counts. 1 credit (2 from January 31, 2027) per page. Takes about a minute.",
    {
      cursor: cursor(),
    },
    post("trending"),
  );
}
