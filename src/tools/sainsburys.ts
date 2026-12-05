import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/sainsburys.ts (Sainsbury's, one of the UK's largest supermarket chains:
// sainsburys.co.uk online groceries, GBP, and the Sainsbury's store locator). 1 credit on every tool. Rules the backend
// enforces and zod here does not: product and reviews take exactly one of url, slug or product_uid; offers exactly one
// of promotion_id, query or category; store exactly one of code or url. No zod `.default()`: the MCP SDK would post a
// defaulted field on every call.

const SITE = "Sainsbury's online groceries (sainsburys.co.uk, one of the UK's largest supermarket chains; prices in GBP)";
const CREDITS =
  "1 credit (credits_used is what was charged). Failed calls and refused inputs are not charged; a not-found is charged. Allow a client timeout of at least 120 s.";
const MARKET = "store, country (gb), currency (GBP), language";
const PRICE =
  "price (the price without a Nectar card, GBP), currency, unit_price {price, measure, measure_amount}, nectar {price, unit_price, non_nectar_price, non_nectar_unit_price, offer, promotion_id, start, end} (the single-item Nectar Price as shown by Sainsbury's; null when there is none), was_price (an earlier price exactly as shown by Sainsbury's beside a price reduction), promotions [{promotion_id (the input of get_sainsburys_offers), offer, type, group, is_nectar, start, end, original_price, url}]";
const ITEM = `position, product_uid (the input of get_sainsburys_product and get_sainsburys_reviews), slug, name, url, image, eans, ${PRICE}, available, labels, rating {average, count}, is_alcoholic`;
const FACETS =
  "facets {groups [{key, name, values [{name, value, count, selected}]}], categories [{category_id, name, count}]} (the site's filter lists with counts, as information)";
const NECTAR = "Nectar Prices need a Nectar card; they are listed as shown by Sainsbury's, with their dates.";
const NOT_BUILT =
  "Not available: store or postcode prices (Sainsbury's online price is national), search suggestions, store stock and delivery slots.";

const SORTS = ["relevance", "price_asc", "price_desc", "rating"] as const;

const page = () => z.number().int().min(1).max(200).optional().describe("Page (default 1); total_pages says how deep the list goes.");
const pageSize = () =>
  z.union([z.literal(30), z.literal(60), z.literal(90)]).optional().describe("Products per page: 30 (default), 60 or 90.");
const sort = () =>
  z.enum(SORTS).optional().describe("relevance (default), price_asc, price_desc or rating (the site's own four orders).");
const productRef = () => ({
  url: z.string().min(20).max(400).optional()
    .describe("A product link: https://www.sainsburys.co.uk/gol-ui/product/<slug>. Send one of url, slug or product_uid."),
  slug: z.string().min(2).max(200).optional()
    .describe("Or the product link's last part (items[].slug, e.g. 'sainsburys-british-semi-skimmed-milk-2-27l-4-pint')."),
  product_uid: z.union([z.string().min(3).max(10), z.number().int().positive()]).optional()
    .describe("Or a Sainsbury's product id (items[].product_uid, e.g. '357937')."),
});
const category = () =>
  z.string().min(3).max(400);

export function registerSainsburysTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/sainsburys/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_sainsburys",
    `Search ${SITE}: query, page, page_size (30, 60 or 90), sort (relevance, price_asc, price_desc, rating), brand, offers_only. Returns ${MARKET}, query, brand, offers_only, sort, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], ${FACETS}, notes. A search with no match answers 200 with count 0. ${NECTAR} ${NOT_BUILT} ${CREDITS}`,
    {
      query: z.string().min(1).max(150).describe("Search text, as typed in the site's search box, e.g. 'semi skimmed milk'."),
      page: page(),
      page_size: pageSize(),
      sort: sort(),
      brand: z.string().min(1).max(80).optional()
        .describe("Keep one brand, as the Brand facet lists it (facets.groups key nav_Brand, e.g. 'Warburtons')."),
      offers_only: z.boolean().optional().describe("true: products on offer (the site's Offers & Nectar Prices filter)."),
    },
    post("search"),
  );

  server.tool(
    "get_sainsburys_product",
    `One product on ${SITE} in full, by link, slug or product id: ${MARKET}, product_uid, slug, name, brand, url, image, images, eans, ${PRICE}, available, labels, rating {average, count}, is_alcoholic, description (the short product description), breadcrumbs [{name, category_id, url}], main_category, department, zone, ingredients, allergy_advice, dietary_information, nutrition [{title, columns, rows [{name, values}]}], nutrition_notes, origin, size, storage, preparation, packaging, manufacturer (the manufacturer's business address), warnings, notes. A product the site does not have is a charged 404. ${NECTAR} ${CREDITS}`,
    productRef(),
    post("product"),
  );

  server.tool(
    "get_sainsburys_reviews",
    `A product's reviews on ${SITE}, 10 a page, newest at the top, by link, slug or product id: ${MARKET}, product_uid, name, slug, url, rating {average, count}, page, page_size, total_pages, has_more, count, reviews [{review_id, title, text, rating, quality_rating, value_rating, submitted_at, date_text, recommends, incentivised, variant {name, url, slug}}], notes. Reviewer names are not returned. A product the site does not have is a charged 404. ${CREDITS}`,
    {
      ...productRef(),
      page: z.number().int().min(1).max(1000).optional().describe("Review page (10 a page, newest at the top; default 1)."),
    },
    post("reviews"),
  );

  server.tool(
    "get_sainsburys_categories",
    `The whole grocery category tree of ${SITE}: ${MARKET}, total_nodes, leaves, with_category_id, count, categories [{name, category_id (the input of get_sainsburys_category), path, url, children [...]}], notes. ${CREDITS}`,
    {},
    post("categories"),
  );

  server.tool(
    "get_sainsburys_category",
    `One category's products on ${SITE} by category id or link, with sort and paging: ${MARKET}, category_id, sort, page, page_size, total, total_pages, has_more, count, items [{${ITEM}}], ${FACETS}, notes. A category id the site does not have is a charged 404. ${NECTAR} ${CREDITS}`,
    {
      category: category()
        .describe("A category id (get_sainsburys_categories categories[].category_id, e.g. '1019342' for Fresh milk) or a category link ending in /c:<id>."),
      page: page(),
      page_size: pageSize(),
      sort: sort(),
    },
    post("category"),
  );

  server.tool(
    "get_sainsburys_offers",
    `Offers on ${SITE}: one offer's product list by promotion id (multibuys such as Buy any 2 for £9.00 with Nectar), or the products on offer for a query or a category, with paging and nectar_only. Returns ${MARKET}, mode (promotion, query or category), promotion_id, promotion {promotion_id, offer, type, group, is_nectar, start, end}, query or category_id, nectar_only, page, page_size, total, total_pages, has_more, page_rows, count, items [{${ITEM}}], facets, notes. Offers are listed as shown by Sainsbury's. A promotion with no product list is a charged 404. ${NECTAR} ${CREDITS}`,
    {
      promotion_id: z.string().min(4).max(300).optional()
        .describe("One offer's product list: a promotion id (items[].promotions[].promotion_id, e.g. '10779119') or its /gol-ui/promo-lister/<id> link. Multibuy offers have a list; a single-item Nectar Price does not. Send one of promotion_id, query or category."),
      query: z.string().min(1).max(150).optional().describe("Or: the products on offer for a search."),
      category: category().optional().describe("Or: the products on offer in a category (category id or link)."),
      nectar_only: z.boolean().optional().describe("true: keep the rows with a Nectar Price or a Nectar offer."),
      page: page(),
      page_size: pageSize(),
      sort: sort(),
    },
    post("offers"),
  );

  server.tool(
    "find_sainsburys_stores",
    `Sainsbury's supermarkets and Local stores within 15 miles of a point (lat / lng; there is no postcode input), nearest at the top, 25 a page, as the Sainsbury's store locator lists them: ${MARKET}, lat, lng, within_miles, page, page_size, total, total_pages, has_more, count, stores [{position, code (the input of get_sainsburys_store), name, short_name, type (main or local), address {line1, line2, city, county, region, postcode, country, country_code}, phone (the store's business line), latitude, longitude, distance_miles, closed, open {is_open, open_until, status, as_of, today, tomorrow}, hours [{day, closed, intervals [{open, close}]}], holiday_hours [{date, description, closed, intervals}], facilities [{group, facilities}], substores [{code, name, type, phone, status, open, hours, holiday_hours}], store_url}], notes. ${CREDITS}`,
    {
      lat: z.number().min(49).max(61).describe("Latitude of the point to search from (in the UK), e.g. 51.5014."),
      lng: z.number().min(-9).max(2.5).describe("Longitude of the point to search from (in the UK), e.g. -0.1419."),
      page: z.number().int().min(1).max(60).optional().describe("Page of 25 stores (default 1)."),
    },
    post("stores"),
  );

  server.tool(
    "get_sainsburys_store",
    `One Sainsbury's store in full by store code or link, as its store page shows it: ${MARKET}, code_requested, code, name, short_name, type, address, phone (the store's business line), latitude, longitude, closed, open, hours, holiday_hours, facilities [{group, facilities}], substores (an Argos, a cafe, a pharmacy inside the store, with their own hours), store_url, notes. A store code the locator does not have is a charged 404. ${CREDITS}`,
    {
      code: z.string().min(4).max(4).optional()
        .describe("A store code (find_sainsburys_stores stores[].code), 4 digits with its leading zeros, e.g. '0009'. Send this or url."),
      url: z.string().min(30).max(300).optional()
        .describe("Or a store link: https://stores.sainsburys.co.uk/<code>/<name> (stores[].store_url)."),
    },
    post("store"),
  );

  server.tool(
    "get_sainsburys_trending",
    `The searches ${SITE} lists as trending now: ${MARKET}, count, terms [{position, term}], notes. Each term is a query for search_sainsburys. ${CREDITS}`,
    {},
    post("trending"),
  );
}
