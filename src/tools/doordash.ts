import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse, type TrimOptions } from "../lib/trim-response.js";

// DoorDash, US restaurants: the restaurants of a city, and one restaurant's menu. Mirrors backend/src/routes/doordash.ts.
// The backend, not zod, checks that a restaurant comes as url or store_id.

const COST =
  "2 credits. Failed calls, incomplete menus and refused inputs are free; a city, cuisine or restaurant DoorDash does not have, and a shop without a menu, is charged. Usually 2 to 25 s; allow 100 s.";

/** One food delivery site's calls; ubereats.ts uses it too. */
export const deliveryPost = (getClient: () => ScavioClient, platform: string) => (endpoint: string, trim?: TrimOptions) =>
  async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/${platform}/${endpoint}`, params), trim);
    } catch (err) {
      return handleApiError(err);
    }
  };

export function registerDoordashTools(server: McpServer, getClient: () => ScavioClient) {
  const post = deliveryPost(getClient, "doordash");

  server.tool(
    "search_doordash_restaurants",
    `Food delivery in the US: the restaurants DoorDash lists for a city, all cuisines or one: store_id, name, url, cuisine, rating, review_count, price_range, address and image. Up to 50 and no second page: ask for a cuisine to get others. cuisines lists the cuisine values this city's page links to. DoorDash can answer the same city with a different list on the next call. The list can include nearby cities and a few grocery or convenience shops, which have no menu to read. No search by street address, no delivery fee or time. For a menu send store_id to get_doordash_menu. ${COST}`,
    {
      city: z.string().min(1).max(300).describe("US city with its two-letter state, e.g. Phoenix, AZ, or a DoorDash city link."),
      cuisine: z.string().min(1).max(60).optional()
        .describe("A DoorDash cuisine, e.g. mexican, thai or bakery; cuisines in the answer lists some. Leave out for the city's main list."),
    },
    post("stores"),
  );

  server.tool(
    "get_doordash_menu",
    `One US restaurant on DoorDash with its whole current menu: sections of items, each with item_id, name, description, price, badge and image, and the restaurant's cuisines, rating, review_count, address, phone, website, opening hours, open_now, offers_delivery, offers_pickup and dashpass. Send url or store_id. Prices are DoorDash's menu prices in USD, before fees, and can differ from the restaurant's own. price_from true means a starting price such as $18.29+; regular_price is the struck price; offer is an offer on several at once, such as 2 for $19.95, and price is then what one costs. Empty fields are left out, so an item without a price is one DoorDash shows without it. An item can be in two sections, such as Most Ordered and its own; item_count at the top counts it once. other_menus names the menus shown at other hours, without their items. No item options or extras, fees, delivery time or review texts. A few restaurants have no menu on DoorDash's website: those answer 502 and are free. ${COST}`,
    {
      url: z.string().min(1).max(2000).optional()
        .describe("DoorDash restaurant link, e.g. https://www.doordash.com/store/rainbow-donuts-phoenix-2160069/."),
      store_id: z.union([z.string().min(1).max(15), z.number().int().positive()]).optional()
        .describe("Instead of url: store_id of search_doordash_restaurants, e.g. 2160069."),
    },
    post("store"),
  );
}
