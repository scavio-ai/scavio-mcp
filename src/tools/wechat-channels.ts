import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// WeChat Channels: 3 endpoints under /api/v1/wechat-channels/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerWechatChannelsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/wechat-channels/");

  server.tool(
    "get_wechat_channels_profile",
    "A WeChat Channels account: name, bio, avatar, region, verification, video and collection counts, live hours and linked WeChat accounts. 6 credits (12 from January 31, 2027). The follower count is filled only for accounts that show it. There is no search and no list of an account's videos. Content is in Chinese.",
    {
      username: z.string().min(1).describe("Channel id shown on the account's page (sph...), or the account id (v2_...@finder) from a video's author.username. Example: sphi9BjV8GK0Zsl."),
    },
    post("profile"),
  );

  server.tool(
    "get_wechat_channels_video",
    "One WeChat Channels video: title, description, cover, length, size, author, and like, favorite, share and comment counts. 5 credits (10 from January 31, 2027). WeChat rounds like and favorite counts above 10,000 to the hundreds, and shows every count from 100,000 up as 100002. Content is in Chinese.",
    {
      video: z.string().min(1).describe("Numeric video id. Example: 15082111255489153148."),
    },
    post("video"),
  );

  server.tool(
    "get_wechat_channels_video_comments",
    "Top-level comments on a WeChat Channels video, up to 25 a page, with like count, date and the commenter's region. 6 credits (12 from January 31, 2027) per page. The author's username is filled only for commenters who have a Channels account. Content is in Chinese.",
    {
      video: z.string().min(1).describe("Numeric video id. Example: 15082111255489153148."),
      cursor: cursor(),
    },
    post("video/comments"),
  );
}
