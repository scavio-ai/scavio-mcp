import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// DeviantArt: 5 endpoints under /api/v1/deviantart/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerDeviantartTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/deviantart/");

  server.tool(
    "search_deviantart",
    "On DeviantArt, works that match a keyword, 30 a page, with title, description, image links and the artist. 1 credit (2 from January 31, 2027) per page. Rows have no view, like or comment counts: get_deviantart_post has them. Takes 15 to 30 seconds.",
    {
      keyword: z.string().min(1).describe("Search words. Example: landscape."),
      category: z.enum(["digital_art", "traditional_art", "photography", "fan_art", "literature", "film_animation", "designs"]).optional().describe("Only works of this category. Default all."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "get_deviantart_popular",
    "Popular works on DeviantArt, up to 30 a page. 1 credit (2 from January 31, 2027) per page. With a category, the list also holds works from earlier years. Rows have no view, like or comment counts: get_deviantart_post has them. Takes 15 to 30 seconds.",
    {
      category: z.enum(["digital_art", "traditional_art", "photography", "fan_art", "literature", "film_animation", "designs"]).optional().describe("Only works of this category. Default all."),
      cursor: cursor(),
    },
    post("popular"),
  );

  server.tool(
    "get_deviantart_user_posts",
    "On DeviantArt, the works in an artist's gallery, 30 a page. 1 credit (2 from January 31, 2027) per page. Rows have no view, like or comment counts: get_deviantart_post has them. Takes 15 to 30 seconds.",
    {
      username: z.string().min(1).describe("DeviantArt username, with or without @, or a profile link. Example: yuumei."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_deviantart_post",
    "On DeviantArt, one work: image links, size, tags, content rating, and view, favorite, comment and download counts. 2 credits (4 from January 31, 2027).",
    {
      url: z.string().min(1).describe("Link of a DeviantArt artwork (deviantart.com/<artist>/art/...). Example: https://www.deviantart.com/yuumei/art/Star-Projector-Kickstarter-now-live%21-1322836704"),
    },
    post("post"),
  );

  server.tool(
    "get_deviantart_profile",
    "On DeviantArt, an artist or group: tagline, avatar, watcher, watching and work counts, page views, favorites and when the account was created. 2 credits (4 from January 31, 2027).",
    {
      username: z.string().min(1).describe("DeviantArt username, with or without @, or a profile link. Example: yuumei."),
    },
    post("profile"),
  );
}
