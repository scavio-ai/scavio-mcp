import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Dribbble: 3 endpoints under /api/v1/dribbble/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerDribbbleTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/dribbble/");

  server.tool(
    "search_dribbble",
    "On Dribbble, shots (design works) that match a keyword, 24 a page, with image, tags, views, likes and the designer. 1 credit (2 from January 31, 2027) per page. View and like counts from about 1,000 up are rounded.",
    {
      keyword: z.string().min(1).describe("Search words. Example: dashboard."),
      sort: z.enum(["popular", "newest", "most_viewed"]).optional().describe("Order of the shots."),
      cursor: cursor(),
    },
    post("search"),
  );

  server.tool(
    "search_dribbble_designers",
    "On Dribbble, designers and studios for hire, up to 30 a page, by specialty, location, rating and budget, with rating, review count, starting price and response time. 1 credit (2 from January 31, 2027) per page. It does not search by name.",
    {
      category: z.enum(["animation", "branding", "illustration", "mobile", "print", "product-design", "typography", "web-design"]).optional().describe("Specialty of the designer."),
      location: z.string().min(1).optional().describe("City, region or country of the designer. Example: London."),
      min_rating: z.number().int().min(1).max(4).optional().describe("Lowest rating, 1 to 4 stars."),
      min_budget: z.number().int().min(0).max(10000).optional().describe("Lowest project budget in US dollars."),
      pro_only: z.boolean().optional().describe("Only accounts with Dribbble Pro."),
      cursor: cursor(),
    },
    post("search/users"),
  );

  server.tool(
    "get_dribbble_profile",
    "On Dribbble, a designer or studio: name, bio, avatar, location, follower count and rating, where the profile shows them. 3 credits (6 from January 31, 2027). Takes up to a minute.",
    {
      username: z.string().min(1).describe("Dribbble username, with or without @, or a profile link. Example: halolab."),
    },
    post("profile"),
  );
}
