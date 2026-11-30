import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/veepee.ts (Veepee's public marketplace catalogue on veepee.fr: home, leisure and
// beauty products from partner sellers; France only, EUR). 1 credit on every tool. Flash sales and keyword search are
// reserved for signed-in Veepee members and are not covered. Rules the backend enforces and zod here does not: product
// takes url, or item_id with its category. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE =
  "the Veepee marketplace (France): Veepee's public marketplace catalogue on veepee.fr (home, leisure and beauty products from partner sellers). French names and labels as the page writes them, prices in EUR as shown to a visitor who is not signed in. Veepee's flash sales and keyword search are reserved for signed-in members and are not covered.";
const BILL = "1 credit. Failed upstream calls and refused inputs are not charged; a not-found is charged. Usually 1-10 s; allow a client timeout of at least 120 s.";
const PRICE =
  "price, price_from (true: the page shows a from-price), currency, lowest_price_30_days (the struck-through price where the page notes it as the seller's lowest price of the last 30 days), comparison_price (the struck-through price where the page notes it as a comparison price: other sellers or the maker's list price), reference_price_note (the page's note on it), discount_percent";
const CARD = `position, item_id, name, brand, color, seller_id, category_path, url, image, ${PRICE}`;
const FILTERS = "filters [{filter, name, input (the parameter that applies it, or null), options [{value, label, count, selected, min, max}] (a tree for product types)}]";
const MARKET = "store, marketplace, host, country, language, currency";
const SORT_NOTE = "Veepee places an item with a from-price by one of its variants' prices, so a price sort is not always strictly ordered by the price shown.";

const categoryPath = () => z.string().min(3).max(400);
const sort = () => z.enum(["relevance", "price_asc", "price_desc"]).optional().describe(`relevance (default), price_asc or price_desc (the page's 3 sorts). ${SORT_NOTE}`);
const page = (size: number) => z.number().int().min(1).max(200).optional().describe(`Results page, 1-200 (${size} products a page); total_pages says how deep the listing goes.`);
const price = (which: string) => z.number().min(0).max(100000).optional().describe(`${which} price in EUR (any bound; the page's own bands are listed in filters).`);

export function registerVeepeeTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/veepee/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_veepee_categories",
    `The category tree of ${SITE} Without input: ${MARKET}, universe_count, count, universes [{universe, category_count, categories [{category, path, url}]}], as the public catalogue sitemap lists them (paths only, no names). With category: universe {universe, name}, category {category, name, path, url}, subcategory_count, node_count, subcategories [{subcategory, name, path, url, subcategory_count, subcategories [{subcategory, name, path, url}]}], as the category's page lists them. A category that is not public is a charged 404. ${BILL}`,
    {
      category: categoryPath().optional().describe("Optional. A category path (universe/category, as the no-input answer lists them), e.g. 'loisirs/high-tech-10491': that category's name, its universe's name and its current subcategories. Leave it out for every universe and category of the public catalogue."),
    },
    post("categories"),
  );

  server.tool(
    "get_veepee_category",
    `One category's products on ${SITE} By category path, 48 a page, in the page's 3 sorts, filtered by brand, colour, gender, product type and price: ${MARKET}, universe {universe, name}, category {category, name, subcategory, subcategory_name, path, url}, page, page_size, total, total_pages, has_more, count, items [{${CARD}}], ${FILTERS}, subcategories (as in get_veepee_categories), sort, filters_applied, redirected_to (the page Veepee answered with when it rewrote the query, else null), notes. A category Veepee does not show publicly, or a subcategory it has retired, is a charged 404 with the reason. ${BILL}`,
    {
      category: categoryPath().describe("A category path: universe/category or universe/category/subcategory (categories[].path, subcategories[].path, items[].category_path), e.g. 'maison/petit-electromenager-11228'. A veepee.fr category link works too."),
      page: page(48),
      sort: sort(),
      brand: z.string().min(1).max(100).optional().describe("A brand as the category's brand filter lists it (filters Brand options[].value), e.g. 'Bosch'."),
      color: z.string().min(1).max(60).optional().describe("A colour as the colour filter lists it (filters Color options[].value), e.g. 'Noir'."),
      gender: z.enum(["female", "male"]).optional().describe("female or male (filters Gender), where the category has that filter."),
      product_type: z.string().min(1).max(120).optional().describe("A product type (filters UnisexCategory options[].value), e.g. '#38:L3/3741/3759/3814/'."),
      price_min: price("Lowest"),
      price_max: price("Highest"),
    },
    post("category"),
  );

  server.tool(
    "get_veepee_product",
    `One item of ${SITE} By item_id with its category, or by link: ${MARKET}, requested_id, item_id, name, brand, brand_slug (the input of get_veepee_brand), color, universe, category_path, url, images, ${PRICE}, variant_count, variants [{variant_id, name, price, lowest_price_30_days, comparison_price, discount_percent, max_order_quantity (the most units one order holds: not a stock count), stock_label}], seller {seller_id, name, legal_name, delivery_conditions [{title, text}], return_conditions [{title, text}]} (a business: no contact details), delivery {estimated_from, estimated_to, price, free_from, text, offer_text}, eco_participation {amount, currency, included_in_price}, repairability_index {score}, extra_discount {text, tiers [{percent, min_order}]}, specs [{group, name, value}] (the seller's datasheet), related_count, related_products [{item_id, name, price, price_from, currency, category_path, url, image}]. No reviews exist on the page. An item Veepee no longer lists is a charged 404. ${BILL}`,
    {
      item_id: z.string().min(6).max(60).optional().describe("A Veepee item id (items[].item_id), e.g. 'bppf98101260', with category."),
      category: categoryPath().optional().describe("The item's universe/category (items[].category_path), e.g. 'maison/art-de-la-table-11291', with item_id: Veepee serves an item under its own category."),
      url: z.string().min(10).max(800).optional().describe("Or a veepee.fr product link (/gr/p/...), instead of item_id and category."),
    },
    post("product"),
  );

  server.tool(
    "get_veepee_brand",
    `One brand's products on ${SITE} By brand slug, 24 a page, in the page's 3 sorts: ${MARKET}, brand {brand, name, url, logo}, page, page_size, total, total_pages, has_more, count, items [{${CARD}}], categories [{name, path, url}] (the brand's top categories), ${FILTERS} (counts; this tool applies sort only), sort, redirected_to, notes. A brand with no current offer is a charged 404. ${BILL}`,
    {
      brand: z.string().min(1).max(300).describe("A brand slug as Veepee's brand pages write it (brand_slug on a product), e.g. 'dyson', 'bosch', 'garmin'."),
      page: page(24),
      sort: sort(),
    },
    post("brand"),
  );
}
