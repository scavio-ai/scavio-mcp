import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/theworks.ts: The Works (www.theworks.co.uk), the UK books, toys, games, jigsaws,
// stationery and crafts store. One market, the United Kingdom in GBP: country is gb only, so it is left out here. Four
// tools, 1 credit each. search / category: per_page 1 to 100 (TW_MAX_PER_PAGE, default 20), page 1 to 500
// (TW_MAX_PAGE), sorts TW_SORTS (default = the site's own order). filters is {key: value or [values]} with keys and
// values as facets[] gives them, at most 5 keys (TW_MAX_FILTERS) and 10 values each (TW_MAX_VALUES); category_id (the
// Categories filter) on search; min_price / max_price in pounds, 0 to 10000, at most 2 decimals. total is the site's own
// count. category: exactly one of category, category_id or url. product: ean (EAN-13 / ISBN-13, 8-digit EAN, ISBN-10 or
// WKS_<EAN>) or url, exactly one. stores: latitude 49 to 61 and longitude -11 to 2.5 (required), radius one of TW_RADII.
// Rules the backend enforces and zod here does not: the filter key and value patterns; category path and link forms;
// ISBN-10 check digit; min_price below max_price; product link form. A page past the last, an unknown EAN or category
// is a charged 404. One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on
// every call.

const SORTS = ["default", "best_selling", "new_arrivals", "a_to_z", "z_to_a", "price_asc", "price_desc"] as const;

const SITE = "The Works (www.theworks.co.uk), the UK books, toys, games, jigsaws, stationery and crafts store";
const MARKET = "One market: the United Kingdom, prices in GBP.";
const PRICES =
  'Prices are as shown on theworks.co.uk: the price and, where the site prints them, the RRP ("RRP") or the earlier price ("Was") and the site\'s own "Save" line (saving_label). RRP and was price are different things; savings are never computed.';
const IN_STORE =
  "The Works describes itself as an in-store retailer with 500+ stores in the UK and Ireland: the site shows the range and its prices, and its product pages ask shoppers to check stock with their local store.";
const ITEM = "{ean, name, url, image, price, rrp, was_price, saving_label, has_offer, in_stock, rating, rating_count}";
const LISTING_RETURNS = `page_type, name, category, category_id, url, page, per_page, sort, filters, total, pages, count, has_next_page, items [${ITEM}], facets [{name, param, key, values [{name, value, min_price, max_price, count, selected}]}], notes`;
const LISTING_LIMITS =
  'Up to 100 items a page (20 by default) and at most 500 pages; total is the site\'s own count of matching items. Each item is a tile as the listing shows it: has_offer is true where the tile carries a multi-buy badge; in_stock is the site\'s own flag; rating and rating_count are the stars and review count shown. facets are the site\'s filter panel with its counts: a value whose param is "filters" goes in filters under its key (e.g. brand, numOfPieces, offer, format, genre, interestAge), one whose param is "category_id" in category_id, and a Price range as min_price and max_price. Multi-buy deals are the Offer filter (key offer).';
const NEXT = "Send items[].ean to get_theworks_product for the named multi-buy offers, the product information list and the category trail.";
const TIME = "Usually 1 to 8 s; allow 45 s.";
const SLOW = "Allow a client timeout of at least 45 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with The Works.";

const page = z.number().int().min(1).max(500).optional()
  .describe("Page number, 1 (default) to 500.");
const perPage = z.number().int().min(1).max(100).optional()
  .describe("Items a page, 1 to 100 (default 20).");
const sort = z.enum(SORTS).optional()
  .describe("default (the site's own order, the default), best_selling, new_arrivals, a_to_z, z_to_a, price_asc or price_desc.");
const filterValue = z.union([z.string().min(1).max(100), z.number(), z.array(z.union([z.string().min(1).max(100), z.number()])).max(10)]);
const filters = z.record(z.string(), filterValue).optional()
  .describe('The site\'s own filters: a facets[].key (e.g. brand, numOfPieces, offer, format, genre, interestAge) to one facets[].values[].value or an array of up to 10, at most 5 keys, e.g. {"brand": "Corner Piece", "numOfPieces": ["1000", "500"]} or {"offer": "2 for £16 Jigsaw Puzzles"}. Several values of one key match any of them.');
const minPrice = z.number().min(0).max(10000).optional()
  .describe("Lowest price in pounds (GBP), as a Price facet value's min_price gives it.");
const maxPrice = z.number().min(0).max(10000).optional()
  .describe("Highest price in pounds (GBP), as a Price facet value's max_price gives it; above min_price.");

export function registerTheworksTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/theworks/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_theworks",
    `One page of ${SITE} search results for keywords (a title, an author, a brand, a kind of item or an EAN / ISBN): every item the results page lists with its EAN, name, price and the RRP or was price as shown, the site's in-stock flag, stars and review count, plus the site's filters with their counts. Sorted by the site's own order (default), best selling, new arrivals, name or price, and narrowed by category, price range or the site's other filters (brand, multi-buy offer, format, age, pieces). ${MARKET} Returns store, country, currency, site, query, ${LISTING_RETURNS}. ${LISTING_LIMITS} Where the site opens one of its categories for a keyword (e.g. jigsaw), the answer is that category's list with page_type category. A search that matches nothing is an empty answer (charged); a page past the last is a charged 404. ${NEXT} ${PRICES} ${IN_STORE} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box: a title, an author, a brand, a kind of item or an EAN / ISBN, e.g. notebook, jigsaw or 9780241810309."),
      category_id: z.string().min(1).max(80).optional()
        .describe("A category id as the Categories filter gives it (facets[].values[].value where param is category_id, e.g. art-paper, fiction-books): the search within that category."),
      page,
      per_page: perPage,
      sort,
      filters,
      min_price: minPrice,
      max_price: maxPrice,
    },
    post("search"),
  );

  server.tool(
    "get_theworks_category",
    `One category of ${SITE} (e.g. Books, Fiction Books, Jigsaw Puzzles, Art Paper) by its path, id or link: the items it lists with the same fields as search_theworks and the site's filters with their counts (sub-categories, brand, multi-buy offer, format, genre, age, pieces, price), sorted by the site's own order (default), best selling, new arrivals, name or price. ${MARKET} Returns store, country, currency, site, ${LISTING_RETURNS}. ${LISTING_LIMITS} A sub-category is a Categories facet value: send it as category_id. An unknown category, or a page past the last, is a charged 404. ${NEXT} ${PRICES} ${IN_STORE} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(400).optional()
        .describe("A category path as the site's links name it, e.g. books, books/fiction-books, toys-and-games/jigsaws or art-and-craft/art-supplies/art-paper; a product's breadcrumb[].category gives them. Send one of category, category_id or url."),
      category_id: z.string().min(1).max(80).optional()
        .describe("A category id as the Categories filter gives it (facets[].values[].value where param is category_id, e.g. jigsaws, fiction-books). Send one of category, category_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A The Works category link, e.g. https://www.theworks.co.uk/c/toys-and-games/jigsaws. Send one of category, category_id or url."),
      page,
      per_page: perPage,
      sort,
      filters,
      min_price: minPrice,
      max_price: maxPrice,
    },
    post("category"),
  );

  server.tool(
    "get_theworks_product",
    `One item of ${SITE} by EAN / ISBN or link: name, item number, format and authors for a book, brand, the price, RRP or was price and "Save" line as shown, the multi-buy offers the page names (e.g. 2 for £16 Jigsaw Puzzles), the site's in-stock flag, product status and stock line, stars and review count, the Product Information list (ISBN, author, publisher, format, brand, pieces, sizes), the category trail and images. ${MARKET} Returns store, country, currency, site, ean, item_number, name, url, format, authors, brand, price, rrp, was_price, saving_label, offers, in_stock, availability, stock_label, rating, rating_count, details [{name, value}], features, breadcrumb [{name, category, url}], category, images, notes. in_stock is the site's own flag, availability the page's product status (e.g. in_stock) and stock_label the line shown beside it, each as given. Send a breadcrumb[].category as category to get_theworks_category. Review texts and stock per store are not returned. An unknown EAN is a charged 404. ${PRICES} ${IN_STORE} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      ean: z.string().min(8).max(30).optional()
        .describe("An EAN-13 or ISBN-13 as items[].ean gives it (e.g. 5052089426665 or 9780241810309), an 8-digit EAN, an ISBN-10, or the item number WKS_<EAN>. Send ean or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A The Works product link as items[].url gives it, e.g. https://www.theworks.co.uk/p/jigsaws/teatime-trouble-1000-piece-jigsaw-puzzle/5052089426665.html. Send url or ean."),
    },
    post("product"),
  );

  server.tool(
    "get_theworks_stores",
    `The Works stores near a point (latitude and longitude in the UK or Ireland, within 15, 30, 50, 100 or 300 miles), in order of distance as the site's store finder lists them: each store's id, name, link, address, coordinates, the distance shown, its own published phone number, the week's opening hours and the site's lines for holiday dates. Returns store, country, site, latitude, longitude, radius_miles, count, stores [{store_id, name, url, address {line1, line2, city, county, postcode, country}, latitude, longitude, distance_label, distance_miles, phone, opening_hours [{day, hours}], special_hours}], notes. distance_label is as shown (e.g. less than a mile) and distance_miles is set where it is a figure. A point with no store in range is an empty answer (charged). Stock per store is not returned; there is no postcode search (send coordinates). ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      latitude: z.number().min(49).max(61)
        .describe("Latitude of the point to search from, e.g. 53.7997 (Leeds)."),
      longitude: z.number().min(-11).max(2.5)
        .describe("Longitude of the point to search from, e.g. -1.5492 (Leeds)."),
      radius: z.union([z.literal(15), z.literal(30), z.literal(50), z.literal(100), z.literal(300)]).optional()
        .describe("Miles: 15 (default), 30, 50, 100 or 300, as the site's store finder offers."),
    },
    post("stores"),
  );
}
