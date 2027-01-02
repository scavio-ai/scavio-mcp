import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { deliveryPost } from "./doordash.js";

// Talabat, United Arab Emirates: the areas it delivers to, the restaurants of an area, and one branch's menu. Mirrors
// backend/src/routes/talabat.ts. The backend, not zod, checks that an area or a branch comes as an id or a link, not both.

const CITIES = ["abu-dhabi", "ajman", "al-ain", "dubai", "fujairah", "ras-al-khaima", "sharjah", "umm-al-quwain"] as const;
const cost = (charged: string) => `1 credit. Failed calls and refused inputs are free${charged}. Usually 2 to 15 s; allow 100 s.`;

const language = z.enum(["en", "ar"]).optional()
  .describe("en (default) or ar: names, cuisines and menus in Arabic where Talabat has them.");

export function registerTalabatTools(server: McpServer, getClient: () => ScavioClient) {
  const post = deliveryPost(getClient, "talabat");

  server.tool(
    "get_talabat_areas",
    `Areas of the United Arab Emirates where Talabat delivers, with area_id, name, city and coordinates: the area_id is what search_talabat_restaurants takes. About 700 in all, 220 of them in Dubai, so send city to keep the answer short. Area links are left out. The UAE only: no other Talabat country. ${cost("")}`,
    { city: z.enum(CITIES).optional().describe("One UAE city. Omit for all areas."), language },
    // area_id does what the link does; without it a city is 40% shorter.
    post("areas", { dropKeys: ["url"] }),
  );

  server.tool(
    "search_talabat_restaurants",
    `Food delivery in the UAE (Dubai, Abu Dhabi, Sharjah and the other emirates): the restaurants and shops that deliver to one area on Talabat, 15 a page, in Talabat's order. Each row has store_id (one branch), brand_id (its chain), name, branch, cuisines, rating, rating_count, open_now, delivery_fee, minimum_order, delivery_minutes and sponsored; kind tells a restaurant from a shop, such as a supermarket, florist or bakery. total and max_page say how much there is, and every page can be read; one past the last is empty and still charged. Fee and minimum order, in AED, are those the website shows for the area without an address: an order can cost more. A rating_count of 100, 500 or 1000 means that many or more. The order can change between calls. There is no search by restaurant name. Get an area_id from get_talabat_areas, and a menu by sending store_id to get_talabat_menu. ${cost("; an area or cuisine Talabat does not have is charged")}`,
    {
      area_id: z.number().int().positive().optional().describe("Area from get_talabat_areas, e.g. 1207 for Al Quoz 1 in Dubai. Send area_id or url."),
      url: z.string().min(1).max(2000).optional()
        .describe("Instead of area_id: a Talabat UAE area link, e.g. https://www.talabat.com/uae/restaurants/1207/al-quoz-1."),
      cuisine: z.string().min(1).max(60).optional()
        .describe("One of cuisines in the answer, e.g. pizza, indian or burgers. With language ar, the Arabic value."),
      page: z.number().int().min(1).max(1000).optional().describe("Page, from 1 (default) to max_page in the answer."),
      language,
    },
    post("stores"),
  );

  server.tool(
    "get_talabat_menu",
    `The whole menu of one restaurant branch on Talabat in the UAE, or of a shop that has one, such as a florist. sections hold items with item_id, name, description, price in AED, regular_price (the price before a discount) and has_options (the options are not listed). When an item's price depends on those options, priced_by_options is true and price is missing. Picks for you repeats items of other sections; item_count counts each once. The branch comes with brand_id, cuisines, rating, rating_count, coordinates, accepts_cash and accepts_card. Delivery fee, minimum order and open_now are in search_talabat_restaurants. Empty fields and item images are left out. Supermarkets have no menu here. Not available: phone numbers, opening hours, service fee, review texts, voucher codes. ${cost(", and so are incomplete menus; a store Talabat does not have, and a supermarket, is charged")}`,
    {
      url: z.string().min(1).max(2000).optional()
        .describe("Talabat UAE menu link with the store's number, e.g. https://www.talabat.com/uae/restaurant/643028/oregano?aid=1207. Send url or store_id."),
      store_id: z.union([z.string().min(1).max(15), z.number().int().positive()]).optional()
        .describe("Instead of url: store_id of search_talabat_restaurants, e.g. 643028."),
      language,
    },
    post("store", { dropKeys: ["image", "logo"] }),
  );
}
