import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Nextdoor: 2 endpoints under /api/v1/nextdoor/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerNextdoorTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/nextdoor/");

  server.tool(
    "get_nextdoor_profile",
    "A public Nextdoor page of a city, a neighborhood or a public agency such as a police department. 1 credit (2 from January 31, 2027). City pages carry the most: residents, average age and income, homeowner share, scores, counts of neighborhoods, groups and classifieds, and FAQs. Neighborhood and agency pages carry name, description and image; the other fields are null. Neighbor profiles, posts and business pages are not available. Takes 30 to 60 seconds.",
    {
      url: z.string().min(1).describe("Link of a city, neighborhood or agency-detail page. Example: https://nextdoor.com/city/austin--tx/"),
    },
    post("profile"),
  );

  server.tool(
    "get_nextdoor_city_neighborhoods",
    "The neighborhoods of a city on Nextdoor with their page links, in alphabetical order, 25 a page. 1 credit (2 from January 31, 2027) per page. Takes about 30 seconds.",
    {
      url: z.string().min(1).describe("Link of a city page. Example: https://nextdoor.com/city/austin--tx/"),
      cursor: cursor(),
    },
    post("city/neighborhoods"),
  );
}
