import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Patreon: 3 endpoints under /api/v1/patreon/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerPatreonTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/patreon/");

  server.tool(
    "get_patreon_profile",
    "On Patreon, a creator's page: what they make, about text, post count, currency, images and launch date. 1 credit (2 from January 31, 2027). Patron counts, tiers and social links are often not available and then come back empty.",
    {
      username: z.string().min(1).describe("The creator's name in the page link, with or without @, or the page link itself. Example: kurzgesagt."),
    },
    post("profile"),
  );

  server.tool(
    "get_patreon_user_posts",
    "On Patreon, a creator's posts, newest first, 20 a page: title, type, like and comment counts, date and link. 1 credit (2 from January 31, 2027) per page. The body of paid posts is not included.",
    {
      username: z.string().min(1).describe("The creator's name in the page link, with or without @, or the page link itself. Example: kurzgesagt."),
      cursor: cursor(),
    },
    post("user/posts"),
  );

  server.tool(
    "get_patreon_top_creators",
    "The creators with the most patrons in a category, or across Patreon with top-1000, 20 a page: rank, patron count, tagline and launch date. 1 credit (2 from January 31, 2027) per page. There is no search by name. Takes about 30 seconds.",
    {
      category: z.enum(["top-1000", "3d-printing", "animals", "animation", "comics", "cosplay", "crafts-diy", "dance-theater", "drawing-painting", "finance", "games", "magazine", "music", "other", "photography", "podcasts", "video", "writing", "adult-3d-printing", "adult-animation", "adult-comics", "adult-cosplay", "adult-crafts-diy", "adult-dance-theater", "adult-drawing-painting", "adult-games", "adult-magazine", "adult-music", "adult-other", "adult-photography", "adult-podcasts", "adult-video", "adult-writing"]).describe("Creator category. top-1000 is the overall ranking."),
      cursor: cursor(),
    },
    post("creators"),
  );
}
