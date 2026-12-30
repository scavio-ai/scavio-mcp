import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { postTo } from "../lib/endpoint.js";

// Snapchat: 4 endpoints under /api/v1/snapchat/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerSnapchatTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/snapchat/");

  server.tool(
    "get_snapchat_profile",
    "A public Snapchat profile: name, bio, subscriber count, verification, category, website, images, related accounts, and how many lenses, highlights and Spotlight videos it shows. 1 credit (2 from January 31, 2027).",
    {
      username: z.string().min(1).describe("Snapchat username of a public profile, with or without @, or a profile link. Example: nba."),
    },
    post("profile"),
  );

  server.tool(
    "get_snapchat_user_stories",
    "On Snapchat, the snaps in a profile's current public story, with media and thumbnail links. 1 credit (2 from January 31, 2027). Empty when the profile has no public story to show.",
    {
      username: z.string().min(1).describe("Snapchat username of a public profile, with or without @, or a profile link. Example: nba."),
    },
    post("user/stories"),
  );

  server.tool(
    "get_snapchat_user_posts",
    "The latest Spotlight videos on a profile in one answer, newest first, with description, date, media links and view counts where Snapchat shows them. 1 credit (2 from January 31, 2027). Rows carry no link of the video page, so get_snapchat_post needs a link you already have.",
    {
      username: z.string().min(1).describe("Snapchat username of a public profile, with or without @, or a profile link. Example: nba."),
    },
    post("user/posts"),
  );

  server.tool(
    "get_snapchat_post",
    "On Snapchat, one Spotlight video by link: text, hashtags, view and share counts, duration, date, author and media links. 1 credit (2 from January 31, 2027).",
    {
      url: z.string().min(1).describe("Link of a Spotlight video. Example: https://www.snapchat.com/@nba/spotlight/W7_EDlXWTBiXAEEniNoMPwAAYbGh5aGVzc3JiAZat0fvOAZataWKlAAAAAw"),
    },
    post("post"),
  );
}
