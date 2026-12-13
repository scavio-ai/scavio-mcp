import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/waterstones.ts: Waterstones (www.waterstones.com), the UK bookseller. One market,
// the United Kingdom in GBP: country is gb only, so it is left out here. Five tools, 1 credit each. search / category:
// 24 items a page (WS_PER_PAGE), page 1 to 100 (WS_MAX_PAGE), sorts WS_SORTS (search default relevance) or
// CATEGORY_SORTS (no relevance; default bestselling). Filters sent back from facets: format (a name or a format id),
// category_id, publisher_id (search and collections only; a category page refuses them), facets (up to 5,
// WS_MAX_FACETS), min_price / max_price (whole pounds, 0 to 5000), min_rating 1 to 5. total is exact below 2400
// (WS_LIST_CAP); where the site shows "2400 items" total is null and total_label carries the text: the most the site
// lists for one listing, never a count. A collection shows no total. category: exactly one of category, collection or
// url. product: isbn or url (both is a 400). bookshops: location (the 10 nearest) or the A-Z directory by page (1 to 30,
// WS_SHOP_DIRECTORY_MAX_PAGE; page with a location is a 400). bookshop: shop or url. Rules the backend enforces and zod
// here does not: query at most 15 words and plain words; category paths and link forms; ISBN-10 check digit;
// min_price not above max_price. A page past the last, an unknown ISBN, category, collection or shop is a charged 404.
// One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["relevance", "bestselling", "price_asc", "price_desc", "rating", "pub_date_asc", "pub_date_desc"] as const;
const CATEGORY_SORTS = ["bestselling", "price_asc", "price_desc", "rating", "pub_date_asc", "pub_date_desc"] as const;

const SITE = "Waterstones (www.waterstones.com), the UK bookseller: books, stationery, games and gifts";
const MARKET = "One market: the United Kingdom, prices in GBP.";
const PRICES =
  "Prices are as shown on waterstones.com: the price and, where the site prints them, the RRP and its \"Save\" line (saving_label). Savings are never computed.";
const ITEM = "{isbn, product_id, name, url, authors [{name, url}], image, price, rrp, format, stock_label, rating}";
const LISTING_RETURNS = `page_type, name, url, page, per_page, sort, filters, applied_filters, total, total_label, pages, count, has_next_page, items [${ITEM}], facets [{name, param, values [{name, value, min_price, max_price}]}]`;
const LISTING_LIMITS =
  'Up to 24 items a page and at most 100 pages. total is the site\'s own count where it is below 2400; where the site shows "2400 items", total is null and total_label carries the text as shown: that is the most the site lists for one listing, not a count of matching items. rating is the stars the card shows (in half stars; no review count on listings); stock_label is the card\'s label as shown (e.g. In stock online, Pre-order). facets are the site\'s filter panel for the listing: send a value back in the field its param names (format, category_id, publisher_id, facets, min_rating); a Price value is sent as min_price and max_price. The site shows no counts on its filters.';
const NEXT = "Send items[].isbn to get_waterstones_product for the full detail.";
const TIME = "Usually 3 to 20 s; allow 60 s.";
const SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Waterstones.";

const page = z.number().int().min(1).max(100).optional()
  .describe("Page number, 1 (default) to 100; 24 items a page.");
const format = z.string().min(1).max(40).optional()
  .describe("paperback, hardback, board_book, spiral_bound, game, vinyl, calendar, cards, or a format id as the Format filter gives it (facets[].values[].value where param is format).");
const facets = z.array(z.string().min(1).max(12)).max(5).optional()
  .describe("Up to 5 filter ids as facets[].values[].value gives them where param is facets, for the site's other filters (e.g. 732 Signed Edition and 733 Exclusive Edition under Edition type, 352 French under Language, 499 Ages 9-12 under Interest age / level).");
const minPrice = z.number().int().min(0).max(5000).optional()
  .describe("Lowest price in whole pounds (GBP); a Price facet value gives min_price and max_price.");
const maxPrice = z.number().int().min(0).max(5000).optional()
  .describe("Highest price in whole pounds (GBP); not below min_price.");
const minRating = z.number().int().min(1).max(5).optional()
  .describe("1 to 5: items rated that many stars and up, as the site's Review ratings filter.");
const categoryId = z.string().min(1).max(12).optional()
  .describe("A category id as the Category filter gives it (facets[].values[].value where param is category_id, e.g. 4899 Fiction, 4972 Non-Fiction, 2602 Children's).");
const publisherId = z.string().min(1).max(12).optional()
  .describe("A publisher id as the Publisher filter gives it (facets[].values[].value where param is publisher_id).");

export function registerWaterstonesTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/waterstones/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_waterstones",
    `One page of ${SITE} search results for keywords (a title, an author, a subject or an ISBN): every item the results page shows with its ISBN, title, authors, format, price and RRP as shown, the card's stock label and stars, plus the site's filters. Sorted by relevance (default), bestselling, price, rating or publication date, and narrowed by format, category, publisher, price, rating or the site's other filters (age, language, edition type). ${MARKET} Returns store, country, currency, site, query, ${LISTING_RETURNS}, notes. ${LISTING_LIMITS} An ISBN or an exact title can open one item's page: page_type is product and items holds that one item. A search that matches nothing is an empty answer with page_type no_results (charged); a page past the last is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box, up to 15 words: a title, an author, a subject or an ISBN, e.g. dune, terry pratchett or 9780340960196."),
      page,
      sort: z.enum(SORTS).optional()
        .describe("relevance (default), bestselling, price_asc, price_desc, rating, pub_date_asc (oldest first) or pub_date_desc (newest first)."),
      format,
      category_id: categoryId,
      publisher_id: publisherId,
      facets,
      min_price: minPrice,
      max_price: maxPrice,
      min_rating: minRating,
    },
    post("search"),
  );

  server.tool(
    "get_waterstones_product",
    `One item of ${SITE} by ISBN / EAN or link: title, format, contributors with their roles (author, illustrator, translator ...), publisher, publication date, pages, language, dimensions and weight, the price, RRP and "Save" line as shown, availability with the stock and dispatch labels shown, the stars and review count shown, the site's subject categories and category paths, images, and the site's own search for the title's other formats and editions. ${MARKET} Returns store, country, currency, site, isbn, product_id, name, title_shown, url, format, contributors [{name, role, url}], publisher, published, pages, language, dimensions_mm {height, width, depth}, weight_g, price, rrp, saving_label, availability, orderable, availability_label, dispatch_label, rating, rating_count, categories, category_paths [[{name, category, url}]], images, other_formats_query, notes. availability is the page's own product status (e.g. in_stock, pre_order, out_of_stock); orderable is false where the page shows the item as not available to order; availability_label and dispatch_label are the labels shown beside the price (e.g. "10+ in stock", "Usually dispatched within 6 days"), a figure such as 10+ returned as shown. rating is in half stars. Send a category_paths[][].category value to get_waterstones_category; send other_formats_query as query to search_waterstones for the other formats and editions. Review texts and stock per shop are not returned. An unknown ISBN is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      isbn: z.string().min(10).max(20).optional()
        .describe("An ISBN-13 or EAN-13 as items[].isbn gives it (hyphens allowed, e.g. 9780340960196), or an ISBN-10. Send isbn or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A Waterstones product link as items[].url gives it, e.g. https://www.waterstones.com/book/dune/frank-herbert/9780340960196. Send url or isbn."),
    },
    post("product"),
  );

  server.tool(
    "get_waterstones_category",
    `One category of ${SITE} (e.g. Science Fiction, Food and Drink, Children's) or one collection (e.g. Signed & Special Editions, Great Book Deals) by its path, name or link: the items it lists with the same fields as search_waterstones, the site's filters and, for a category, its sub-categories. Sorted by bestselling (default), price, rating or publication date. A category page filters by format, facets, price and rating; a collection also by category_id and publisher_id (a category page refuses those two: send the sub-category itself as category). ${MARKET} Returns store, country, currency, site, category, collection, ${LISTING_RETURNS}, subcategories [{name, category, url}], notes. ${LISTING_LIMITS} A collection shows no total; pages is the site's own page count. Send a subcategories[].category as category for a narrower category. An unknown category or collection, or a page past the last, is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(400).optional()
        .describe("A category path as the site's category links name it, e.g. fiction/science-fiction-fantasy-horror/science-fiction, fiction/crime-thrillers-mystery, non-fiction/food-drink or childrens-teenage-education; a product's category_paths and a category's subcategories give them. Send one of category, collection or url."),
      collection: z.string().min(1).max(120).optional()
        .describe("A collection as its link names it, e.g. special-editions (Signed & Special Editions) or great-book-deals. Send one of category, collection or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A Waterstones category or collection link, e.g. https://www.waterstones.com/category/fiction/crime-thrillers-mystery or https://www.waterstones.com/campaign/special-editions. Send one of category, collection or url."),
      page,
      sort: z.enum(CATEGORY_SORTS).optional()
        .describe("bestselling (default), price_asc, price_desc, rating, pub_date_asc (oldest first) or pub_date_desc (newest first)."),
      format,
      category_id: categoryId.describe("For a collection only: a category id as the Category filter gives it (facets[].values[].value where param is category_id)."),
      publisher_id: publisherId.describe("For a collection only: a publisher id as the Publisher filter gives it (facets[].values[].value where param is publisher_id)."),
      facets,
      min_price: minPrice,
      max_price: maxPrice,
      min_rating: minRating,
    },
    post("category"),
  );

  server.tool(
    "get_waterstones_bookshops",
    `Waterstones bookshops near a town, city or postcode (the 10 nearest as the site's shop finder lists them, with the distance it shows in miles), or the site's A-Z shop directory a page at a time: each shop's name, link, address, the opening line for today or tomorrow as shown and the facilities shown (Café, Step-free access, Wi-Fi, Toilets). Returns store, country, site, location, page, pages, has_next_page, count, shops [{shop, name, url, address, distance_miles, opening_label, facilities}], notes. A location the finder places no shop near answers an empty list with the finder's own message in notes. Send shops[].shop to get_waterstones_bookshop for opening times, coordinates and the shop's phone. Stock per shop is not returned. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      location: z.string().min(1).max(60).optional()
        .describe("A town, city or postcode, e.g. Leeds, Piccadilly or EH2 2AN: the shops nearest it, on one page. Leave it out for the A-Z directory."),
      page: z.number().int().min(1).max(30).optional()
        .describe("For the A-Z directory only (no location): the page, 1 (default) to 30. Sending page with a location is refused."),
    },
    post("bookshops"),
  );

  server.tool(
    "get_waterstones_bookshop",
    `One Waterstones bookshop by its name or link: address, coordinates, facilities, the opening times the shop page lists for the coming days (about two and a half weeks ahead) with the site's notes for special days (e.g. Christmas Eve, Late Night Shopping), and the shop's own published phone number. Returns store, country, site, shop, shop_id, name, url, address, latitude, longitude, facilities, opening_label, opening_times [{day, date_label, opens, closes, closed, note}], phone, notes. opens and closes are as shown; closed is true on a closed day; date_label is the date as shown. Stock per shop is not returned. An unknown shop is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      shop: z.string().min(1).max(300).optional()
        .describe("A shop as shops[].shop gives it, e.g. leeds-93 or edinburgh-west-end. Send shop or url."),
      url: z.string().min(20).max(300).optional()
        .describe("A Waterstones bookshop link, e.g. https://www.waterstones.com/bookshops/leeds-93. Send url or shop."),
    },
    post("bookshop"),
  );
}
