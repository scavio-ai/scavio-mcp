import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/scan.ts: Scan (www.scan.co.uk, the UK PC components and computer shop: graphics cards,
// processors, gaming PCs, laptops, monitors, pro audio), the UK store only, GBP including VAT, no country parameter. 1
// credit on every tool. The store lists every result of a search or listing on one page; sort, brand, in_stock,
// price_min / price_max, page and page_size are applied by Scavio over that full list. Rules the backend enforces and zod
// here does not: query must hold a letter or a digit; sort aliases (relevance, price_low_to_high, a_z, manufacturer, ...)
// are read too; brand names are at most 60 characters; price_min <= price_max; category takes exactly one of path or url
// (a path after /shop/ or todayonly; a url on www.scan.co.uk naming /shop/... or /todayonly); product takes exactly one of
// id or url (the id is Scan's LN code, e.g. LN156892, the url a /products/ link). An unknown listing, a department page
// or an unknown product is a charged 404. Usually 2 to 8 s; allow 60 s (backend TIME). No zod `.default()`: the MCP SDK
// would post a defaulted field on every call.

const SORTS = ["featured", "price_asc", "price_desc", "name_asc", "name_desc", "brand"] as const;

const SITE = "Scan (scan.co.uk, the UK PC components and computer shop: graphics cards, processors, motherboards, memory, storage, gaming PCs, laptops, monitors, peripherals and pro audio)";
const MARKET = "Store: the UK store only, prices in GBP including VAT.";
const PRICES =
  "Prices are as shown by Scan in GBP including VAT: price is the price it asks now and was_price the price it shows struck through next to it, with its own label in was_price_label (Was or RRP); null when it shows one price, and every price field is null when Scan shows no price for an item. Savings are never computed.";
const STOCK =
  "availability is Scan's own stock line (In stock, Low stock, Pre order, Due 20th Dec, ETA 1-2 days) and availability_detail its longer wording; in_stock is the store's own in-stock flag and built_to_order marks systems Scan builds to order. Scan shows no unit counts.";
const RATING = "rating and review_count are the star average and review count Scan shows; review texts are not returned.";
const FULL_LIST =
  "Scan lists every result on one page, so one call covers them all (total_results); sort, brand, in_stock, price_min / price_max, page and page_size are applied by Scavio over that full list, and total counts what is left.";
const ROW =
  "{id, name, description, url, image, brand, section, price, price_text, was_price, was_price_text, was_price_label, availability, availability_detail, in_stock, built_to_order, configurable, delivery_estimate, delivery_note, rating, review_count, tags, key_specs, position}";
const LISTING_OUT = `brand, in_stock, price_min, price_max, sort, page, page_size, total_results, total, total_pages, count, has_more, items [${ROW}], brands [{name, count}]`;
const TIME = "Usually 2 to 8 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Scan.";

const listing = {
  brand: z.union([z.string().min(1).max(60), z.array(z.string().min(1).max(60)).max(10)]).optional()
    .describe('One brand or a list of up to 10, as brands[].name of an answer shows them, e.g. ["ASUS", "MSI"].'),
  in_stock: z.boolean().optional()
    .describe("true: only items Scan marks in stock."),
  price_min: z.number().min(0).max(100000).optional()
    .describe("Lowest price in GBP including VAT."),
  price_max: z.number().min(0).max(100000).optional()
    .describe("Highest price in GBP including VAT."),
  sort: z.enum(SORTS).optional()
    .describe("featured (default, the store's own order), price_asc, price_desc, name_asc, name_desc or brand: applied by Scavio over the full list (items with no shown price sort last on price)."),
  page: z.number().int().min(1).max(100).optional()
    .describe("The page of rows, 1 to 100 (default 1)."),
  page_size: z.number().int().min(1).max(100).optional()
    .describe("Rows a page, up to 100 (default 50)."),
};

export function registerScanTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/scan/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_scan",
    `What the search of ${SITE} finds for the words typed (a keyword, an LN code or a model number): each row with the price as shown, the struck-through Was or RRP price, the stock line and its wording, the in-stock flag, the delivery day, the star average and review count, brand, key specifications and the store's tags, plus the store's matching category links. ${FULL_LIST} ${MARKET} Returns store, country, currency, query, ${LISTING_OUT}, categories [{name, path, parent, parent_path}], sorts, notes. Send items[].id to get_scan_product and categories[].path to get_scan_category. ${PRICES} ${STOCK} ${RATING} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words typed into the Scan search box: a keyword, an LN code or a model number, e.g. rtx 5070."),
      ...listing,
    },
    post("search"),
  );

  server.tool(
    "get_scan_category",
    `One listing of ${SITE} by its path or link: a listing (e.g. GeForce RTX 5070 graphics cards), a section page ending in /all with every listing of that section, or the store's offers page (todayonly). The same rows as search_scan, each with the block of the page it sits in. ${FULL_LIST} ${MARKET} Returns store, country, currency, path, url, page_title, ${LISTING_OUT}, sections [{name, count}], sorts, notes. ${PRICES} ${STOCK} ${RATING} A path the store does not have, or a department page that lists no products itself (e.g. gaming), is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      path: z.string().min(1).max(400).optional()
        .describe("A Scan listing as the part of its link after /shop/: categories[].path of search_scan or get_scan_suggestions, or a product's categories[].path, e.g. gaming/gpu-nvidia-gaming/geforce-rtx-5070-graphics-cards or gaming/gpu-nvidia-gaming/all; todayonly is the store's offers page. Send path or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a listing link on Scan, e.g. https://www.scan.co.uk/shop/gaming/gpu-nvidia-gaming/geforce-rtx-5070-graphics-cards."),
      ...listing,
    },
    post("category"),
  );

  server.tool(
    "get_scan_product",
    `One product of ${SITE} by its LN code or link: the price as shown, the struck-through Was or RRP price, the stock line and its wording, the in-stock flag, condition (new or refurbished), the delivery day, cut-off line and delivery and in-store pickup choices with their prices, manufacturer part number and barcode number, brand, breadcrumb, star average and review count, tags, model variants with their prices, the full specification table, warranty terms, images and the items frequently bought together with their prices. ${MARKET} Returns store, country, currency, requested, product {id, name, description, url, brand, mpn, gtin, condition, images, price, price_text, was_price, was_price_text, was_price_label, availability, availability_detail, in_stock, built_to_order, tags, rating, review_count, delivery_estimate, delivery_message, delivery_note, delivery_options [{name, detail, price, price_text}], categories [{name, path}], variants [{type, options [{label, url, price, price_text, availability, selected}]}], specs [{group, name, value}], warranty [{name, value}], bought_together [{id, name, url, price, price_text}]}, notes. ${PRICES} ${STOCK} ${RATING} A product the store does not have is a charged 404. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      id: z.string().min(1).max(20).optional()
        .describe("Scan's LN code: items[].id of search_scan or get_scan_category, or products[].id of get_scan_suggestions, e.g. LN156892. Send id or url, not both."),
      url: z.string().min(20).max(1000).optional()
        .describe("Or a product link on Scan, e.g. https://www.scan.co.uk/products/asus-prime-nvidia-geforce-rtx-5070-oc-12gb-gddr7-ray-tracing-graphics-card-dlss-4-6144-core-2587-mhz."),
    },
    post("product"),
  );

  server.tool(
    "get_scan_suggestions",
    `What the search box of ${SITE} shows as words are typed, in its own order: matching categories with their paths and the section above each, and products with their LN codes, links, images, prices as shown, struck-through prices, in-stock flags and the store's tags. Send a product id to get_scan_product and a category path to get_scan_category. ${MARKET} Returns store, country, currency, query, count, categories [{name, path, parent, parent_path}], products [{id, name, url, image, price, was_price, in_stock, tags}], notes. Prices are in GBP including VAT as shown by Scan; every price is null when Scan shows no price. ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("The first letters or words of a search, as typed into the Scan search box, e.g. rtx 5070."),
    },
    post("suggestions"),
  );
}
