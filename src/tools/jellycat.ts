import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/jellycat.ts: Jellycat's own stores (soft toys and plush: Bashful bunnies, Amuseables,
// baby, books, gifts), six stores by `country`: us (us.jellycat.com, also serving Canada, USD), gb (jellycat.com, GBP),
// eu (eu.jellycat.com, EUR, English), de and fr (EUR, German / French), kr (kr.jellycat.com, KRW, Korean). Each store has
// its own catalog and product ids: an id from one store is not valid in another. 1 credit on every tool. Rules the backend
// enforces and zod here does not: country must be one of the six (aliases uk, usa accepted); sort must be default,
// price_asc, price_desc, name_asc or name_desc (relevance / featured = default); query must hold a letter or a digit;
// product ids are 1 to 7 digits; category takes exactly one of path or url (a path of up to 4 lowercase segments, a link
// on a Jellycat store), product and reviews exactly one of id or url; a link's store must agree with country when both
// are sent; variant options are 1 to 5 {option id: value id} pairs of digits. A path, product or size choice the store
// does not have is a charged 404. Usually 2 to 8 s; allow 60 s (backend TIME). No zod `.default()`: the MCP SDK would post
// a defaulted field on every call.

const SITE = "Jellycat's own store (soft toys and plush: Bashful bunnies, bears, dragons, Amuseables, baby toys, bags, books and gifts)";
const MARKETS =
  "Stores: us (default; us.jellycat.com, which also serves Canada; USD), gb (jellycat.com, GBP), eu (eu.jellycat.com, EUR, English), de (EUR, German), fr (EUR, French) and kr (KRW, Korean), each in its own language and currency. Each store has its own catalog and product ids: an id from one store is not valid in another, so send it with the same country.";
const PRICES =
  "Prices are as shown by Jellycat in the store's currency (US prices before sales tax, the other stores with VAT included): price is the lowest price a card shows and price_max the highest when it shows a range across sizes; was_price and rrp_price are the store's own struck-through and recommended prices when it shows them. Savings are never computed.";
const STATE =
  "state is the store's own button: available, unavailable (out of stock) or retired (the button the store labels Retired, in its language), with state_text its label as shown.";
const ROW = "{id, name, url, image, price, price_max, price_text, was_price, was_price_text, rrp_price, rrp_price_text, state, state_text, position}";
const SORT_HELP =
  "default (the store's own order; relevance and featured mean the same), price_asc, price_desc, name_asc (A to Z) or name_desc (Z to A).";
const TIME = "Usually 2 to 8 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Jellycat.";

const SORTS = ["default", "relevance", "featured", "price_asc", "price_desc", "name_asc", "name_desc"] as const;

const country = z.string().min(2).max(10).optional()
  .describe("us (default; also serves Canada, USD), gb (GBP), eu (EUR, English), de (EUR, German), fr (EUR, French) or kr (KRW, Korean): the Jellycat store.");
const productId = z.union([z.string().min(1).max(8), z.number().int().positive()]);
const productUrl = z.string().min(20).max(1000).optional()
  .describe("Or a product link on a Jellycat store, e.g. https://us.jellycat.com/bashful-silver-bunny/; the store is read from it (country, when sent, must agree).");

export function registerJellycatTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/jellycat/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_jellycat",
    `What the search of ${SITE} finds for the words typed. 16 cards a page with the store's own result count, each with its id, name, link, image, the price or price range across sizes as shown, the store's struck-through and recommended prices when it shows them, and the state of its button; the store's sorts by price and name. ${MARKETS} Returns store, country, currency, language, query, sort, page, page_size, total, total_pages, count, has_more, items [${ROW}], sorts, notes. Send items[].id with the same country to get_jellycat_product, get_jellycat_variant or get_jellycat_reviews. ${PRICES} ${STATE} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the store's search box, e.g. bunny (the store's language works best, e.g. hase on de)."),
      country,
      sort: z.enum(SORTS).optional().describe(SORT_HELP),
      page: z.number().int().min(1).max(100).optional()
        .describe("The page of results, 1 to 100 (default 1)."),
    },
    post("search"),
  );

  server.tool(
    "get_jellycat_category",
    `One listing of ${SITE} by its path or link: an animal group (bears, bunnies, dragons and dinosaurs), Amuseables, baby, books, gift ideas or a collection (best sellers, new, Christmas). 24 cards a page with the same fields as search_jellycat, the listing's title, its sorts and paging; the store shows no total on its listings, has_more tells when there is a next page. ${MARKETS} Returns store, country, currency, language, path, url, title, sort, page, page_size, count, has_more, items [${ROW}], sorts, notes. ${PRICES} ${STATE} A path the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A listing on the store as a path: categories[].path or children[].path of get_jellycat_categories, e.g. animals/bears, amuseables or collections/best-sellers. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on a Jellycat store, e.g. https://us.jellycat.com/animals/bears; the store is read from it (country, when sent, must agree)."),
      country,
      sort: z.enum(SORTS).optional().describe(SORT_HELP),
      page: z.number().int().min(1).max(100).optional()
        .describe("The page of results, 1 to 100 (default 1)."),
    },
    post("category"),
  );

  server.tool(
    "get_jellycat_categories",
    `The menu of ${SITE}, in the store's language: its groups (animals, Amuseables, accessories, baby, books, personalised, gifts, collections) and their listings, each with the path to send to get_jellycat_category with the same country. ${MARKETS} Returns store, country, currency, language, count, categories [{id, name, path, url, children [{id, name, path, url}]}], notes. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      country,
    },
    post("categories"),
  );

  server.tool(
    "get_jellycat_product",
    `One product of ${SITE} by its id or link: name, the SKU, GTIN, price, stock flags and message of the size the page shows first, the page's button (available, out of stock or retired, with its label) and the page's own offer status (InStock, OutOfStock, Discontinued), every size it offers with its code, its size options (for get_jellycat_variant), the store's own status for it (e.g. Live, Retired), dimensions, sitting height and release date, the product facts the store lists (materials, filling, age, care, safety, book facts), categories, breadcrumbs, images, and the rating with the page's first 5 reviews (stars, title, text, date; reviewer names are not returned). ${MARKETS} Returns store, country, currency, language, requested, product {id, name, url, sku, gtin, price, price_text, price_includes_tax, in_stock, purchasable, message, state, state_text, retired, availability, selected_size, sizes [{variant_id, sku, name, options, selected, status, retired, dimensions, sitting_height, release_date}], rating {average, count}, reviews, categories, breadcrumbs, images, details}, notes. Prices are as shown by Jellycat in the store's currency. Not offered: personalisation choices, store stock, stores. A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: productId.optional()
        .describe("The store's product id: items[].id of search_jellycat or get_jellycat_category on the same store, e.g. 303. Send id or url, not both."),
      url: productUrl,
      country,
    },
    post("product"),
  );

  server.tool(
    "get_jellycat_variant",
    `The price, codes (SKU, GTIN) and stock flag ${SITE} shows for one size of a product: send the product id and that size's options from get_jellycat_product (sizes[].options). in_stock is the store's own flag for the size, purchasable and message the store's own (message is its text when the size cannot be bought now). Nothing is added to a bag. ${MARKETS} Returns store, country, currency, language, product_id, options, variant {variant_id, sku, gtin, upc, mpn, price, price_text, currency, price_includes_tax, in_stock, purchasable, message}, notes. Prices are as shown by Jellycat in the store's currency. A size choice the store does not offer for the product is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: productId
        .describe("The store's product id: product.id of get_jellycat_product on the same store, e.g. 303."),
      options: z.record(z.string(), z.union([z.string().min(1).max(8), z.number().int().positive()]))
        .describe('The size choice: sizes[].options of get_jellycat_product, as {option id: value id}, e.g. {"140": "324"} (1 to 5 pairs).'),
      country,
    },
    post("variant"),
  );

  server.tool(
    "get_jellycat_reviews",
    `The reviews a product page of ${SITE} shows, 5 a page, newest first: the store's own average and review count, and each review's stars, title, text and date (date_text as the store writes it). Reviewer names are not returned. ${MARKETS} Returns store, country, currency, language, product_id, name, page, page_size, total_pages, has_more, rating {average, count}, count, reviews [{rating, title, text, date, date_text}], notes. A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: productId.optional()
        .describe("The store's product id: items[].id of search_jellycat or get_jellycat_category on the same store, e.g. 1288. Send id or url, not both."),
      url: productUrl,
      country,
      page: z.number().int().min(1).max(500).optional()
        .describe("The page of reviews, 5 a page, 1 to 500 (default 1)."),
    },
    post("reviews"),
  );
}
