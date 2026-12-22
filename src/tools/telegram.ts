import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Telegram: 8 endpoints under /api/v1/telegram/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerTelegramTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/telegram/");

  server.tool(
    "get_telegram_channel",
    "A public Telegram channel: name, description, avatar, subscriber count, how many photos, videos and links it has posted, and whether it is verified. 1 credit.",
    {
      username: z.string().min(1).describe("Public username, with or without @, or a t.me link. Private invite links do not work. Example: telegram."),
    },
    post("channel"),
  );

  server.tool(
    "get_telegram_channel_posts",
    "The 20 newest posts of a public Telegram channel, newest first, with text, view count, media and link preview. 1 credit. There are no further pages: use search_telegram_channel to reach older posts.",
    {
      username: z.string().min(1).describe("Public username, with or without @, or a t.me link. Private invite links do not work. Example: telegram."),
    },
    post("channel/posts"),
  );

  server.tool(
    "search_telegram_channel",
    "Posts of one public Telegram channel that contain a keyword, across its whole history, newest first, 20 a page. 1 credit per page.",
    {
      username: z.string().min(1).describe("Public username, with or without @, or a t.me link. Private invite links do not work. Example: telegram."),
      keyword: z.string().min(1).describe("Search words. Example: stories."),
      cursor: cursor(),
    },
    post("channel/search"),
  );

  server.tool(
    "search_telegram",
    "Posts of public Telegram channels that match a keyword, 20 a page, with view count and reactions. 1 credit per page. Filter by post date: a dated search is slower and can take over a minute.",
    {
      keyword: z.string().min(1).describe("Search words. Example: nasa."),
      since: z.string().min(1).optional().describe("Only posts from this date on. Example: 2026-12-01."),
      until: z.string().min(1).optional().describe("Only posts up to this date. Example: 2026-12-01."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_telegram_post",
    "One post of a public Telegram channel: text, view count, date, media, link preview, reactions, author signature and where it was forwarded from. 1 credit.",
    {
      url: z.string().min(1).describe("Link of a post in a public channel: https://t.me/<channel>/<post number>. Example: https://t.me/telegram/400"),
    },
    post("post"),
  );

  server.tool(
    "get_telegram_post_comments",
    "Comments under a post of a public Telegram channel, newest first, up to 50 a page, with reactions, and the total number of comments. 1 credit per page. Empty when the channel has comments turned off. Most large channels have comments off.",
    {
      url: z.string().min(1).describe("Link of a post in a public channel: https://t.me/<channel>/<post number>. Example: https://t.me/telegram/400"),
      cursor: cursor(),
    },
    post("post/comments"),
  );

  server.tool(
    "get_telegram_group",
    "A public Telegram group or channel: numeric id, type, title, description, member count, members online, creation date, and the verified, scam and fake marks. 1 credit. It does not list members.",
    {
      username: z.string().min(1).describe("Public username, with or without @, or a t.me link. Private invite links do not work. Example: telegram."),
    },
    post("group"),
  );

  server.tool(
    "get_telegram_user",
    "The public profile of a Telegram bot or account: name, bio, avatar, links in the bio, and the verified, scam and fake marks. 1 credit. Bots also carry their monthly user count. A channel name is not accepted here.",
    {
      username: z.string().min(1).describe("Public username, with or without @, or a t.me link. Private invite links do not work. Example: BotFather."),
    },
    post("user"),
  );
}
