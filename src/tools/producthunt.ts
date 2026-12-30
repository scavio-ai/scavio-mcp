import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { cursor, postTo } from "../lib/endpoint.js";

// Product Hunt: 4 endpoints under /api/v1/producthunt/. No zod `.default()`: the MCP SDK would post it on every call.

export function registerProducthuntTools(server: McpServer, getClient: () => ScavioClient) {
  const post = postTo(getClient, "/api/v1/producthunt/");

  server.tool(
    "get_producthunt_trending",
    "Products launching on Product Hunt today, 20 a page, in the site's order: name, tagline and link. 1 credit (2 from January 31, 2027) per page. Votes are not included.",
    {
      cursor: cursor(),
    },
    post("trending"),
  );

  server.tool(
    "get_producthunt_product",
    "A Product Hunt product: name, tagline, description, website, topics, rating, review and follower counts, and its latest launch. 2 credits (4 from January 31, 2027). Takes 30 to 50 seconds.",
    {
      url: z.string().min(1).describe("Product link, or its short name (notion). Example: https://www.producthunt.com/products/notion"),
    },
    post("product"),
  );

  server.tool(
    "get_producthunt_product_reviews",
    "On Product Hunt, up to 20 reviews of a product as shown on its page: star ratings out of 5, what the reviewer likes and dislikes, tagged pros and cons, votes and author. 1 credit (2 from January 31, 2027). Not every review of a much-reviewed product is included. Takes about 30 seconds.",
    {
      url: z.string().min(1).describe("Product link, or its short name (notion). Example: https://www.producthunt.com/products/notion"),
    },
    post("product/reviews"),
  );

  server.tool(
    "get_producthunt_launch",
    "One Product Hunt launch by its number: name, tagline, current vote count, whether it was featured, and its rank of the day when it placed. 1 credit. A site's Product Hunt badge carries the number as post_id.",
    {
      launch_id: z.string().min(1).describe("Launch number, or a badge link that carries post_id. Example: 106091."),
    },
    post("launch"),
  );
}
