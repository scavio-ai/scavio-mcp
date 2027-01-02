import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { deliveryPost } from "./doordash.js";

// Uber Eats, US restaurants: the restaurants of a city, and one restaurant's menus. Mirrors backend/src/routes/ubereats.ts.
// The backend, not zod, checks that a restaurant comes as url or store_id and that page is not sent with cuisine.

const COST =
  "1 credit. Free: failed calls, incomplete menus, refused inputs. Charged: a city, cuisine or restaurant Uber Eats does not have, and a shop without a menu. Usually 2 to 20 s; allow 100 s.";

export function registerUbereatsTools(server: McpServer, getClient: () => ScavioClient) {
  const post = deliveryPost(getClient, "ubereats");

  server.tool(
    "search_ubereats_restaurants",
    `US restaurants with food delivery on Uber Eats, by city: 20 a page for 5 pages, or about 20 of one cuisine. Each has store_id, name and url; cuisines and address come with the first page of a city only, image and offer not on every page. Ratings are not in this list: get_ubereats_menu has them. The top-level cuisines are the values this city accepts. Results can change between calls and take in nearby cities and grocery, convenience or liquor shops, whose menus cannot be read. Cities only, no street address; fees and delivery times are not returned. Next step: store_id to get_ubereats_menu. ${COST}`,
    {
      city: z.string().min(1).max(300).describe("US city and two-letter state, e.g. Phoenix, AZ, or an Uber Eats US city link."),
      cuisine: z.string().min(1).max(60).optional()
        .describe("One of the cuisines this city's answer lists, e.g. mexican, pizza or thai. Omit for all restaurants."),
      page: z.number().int().min(1).max(5).optional().describe("Page of the city's main list, 1 to 5. Defaults to 1. Not with cuisine."),
    },
    post("stores"),
  );

  server.tool(
    "get_ubereats_menu",
    `Every menu of one US restaurant on Uber Eats in a single answer, also those served at other hours, such as Breakfast next to Lunch/Dinner. menus hold sections, sections hold items: item_id, name, description, price, calories, offer, badge, sold_out and has_options (that an item has options, not which). Also rating, review_count as shown (7000+), price_range, address, phone, chain, open_now, hours per menu, offers_delivery and offers_pickup. Send url or store_id. price is the Uber Eats menu price in USD before fees and may not match the restaurant's own; 0 is free, such as a sauce; with priced_by_options true there is no price, because the chosen options set it. The same item can stand in two sections or menus, and item_count counts it once. Fields without a value and all images are left out. A large menu is a long answer. Not covered: fees, delivery time, the options themselves, review texts, promo codes, restaurants outside the US. ${COST}`,
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Uber Eats US restaurant link, e.g. https://www.ubereats.com/store/taco-bell-7153-e-thomas-rd/GE3Aei6BSX-3sz4ryggrrg."),
      store_id: z.string().min(1).max(40).optional()
        .describe("Instead of url: store_id of search_ubereats_restaurants, e.g. GE3Aei6BSX-3sz4ryggrrg."),
    },
    // A chain's menus are over 120 KB, a quarter of it image links.
    post("store", { dropKeys: ["image"] }),
  );
}
