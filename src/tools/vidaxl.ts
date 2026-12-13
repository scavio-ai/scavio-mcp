import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/vidaxl.ts: vidaXL, the online home, garden and furniture store, on its English
// storefronts (VX_COUNTRIES): gb (vidaxl.co.uk, GBP, the default), ie (vidaxl.ie, EUR), au (vidaxl.com.au, AUD) and ae
// (en.vidaxl.ae, AED), each with its own range and prices. Three tools, 1 credit each. search / category: 30 items a
// page (VX_PER_PAGE), page 1 to 400 (VX_MAX_PAGE), sorts VX_SORTS (recommended = the site's own order, the default).
// filters is {key: value or [values]} with keys and values as facets[] gives them, at most 5 keys (VX_MAX_FILTERS) and
// 10 values each (VX_MAX_VALUES); category_id (the Categories filter) on search; min_price / max_price in the
// storefront's currency, at most 2 decimals. category: category_id or url, exactly one. product: ean (EAN-13) or url,
// exactly one. Listing items carry lowest_price_30_days but no saving_label; the product carries both. Rules the
// backend enforces and zod here does not: country and sort aliases (uk = gb ...); the filter key and value patterns;
// category id and link forms; EAN-13 check digit; min_price below max_price; a link's storefront agreeing with
// country. A page past the last, an unknown category or an EAN the storefront does not sell is a charged 404. One
// backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SORTS = ["recommended", "best_selling", "price_asc", "price_desc", "newest", "a_to_z", "z_to_a"] as const;

const SITE = "vidaXL, the online home, garden and furniture store";
const MARKETS =
  "Storefronts: gb (vidaxl.co.uk, GBP, the default), ie (vidaxl.ie, EUR), au (vidaxl.com.au, AUD) and ae (en.vidaxl.ae, AED), each with its own range and prices (never a conversion); an EAN one storefront sells can be missing on another. A link sets the storefront by itself.";
const PRICES =
  'Prices are as shown on vidaXL in the storefront\'s currency: lowest_price_30_days is the figure the site prints struck through beside a price as "The lowest price in the last 30 days has been", null where it shows none. Savings are never computed.';
const ITEM =
  "{ean, sku, product_group_id, name, url, image, price, lowest_price_30_days, labels, unit_price_label, variation_options [{name, values}], colour_swatches [{colour, ean, name, url, price, selected}], categories [{name, category_id}]}";
const LISTING_RETURNS = `page_type, name, category_id, url, page, per_page, sort, sort_label, filters, total, pages, count, has_next_page, items [${ITEM}], facets [{name, param, key, values [{name, value, count, selected, url}]}], price_range {min, max}, notes`;
const LISTING_LIMITS =
  'Up to 30 items a page and at most 400 pages; total is the site\'s own count of matching items. Each item is a tile as the listing shows it: labels are the site\'s own lines (e.g. New lower price, Less than 3 left), variation_options the variation chips and colour_swatches each colour with its own EAN and the price the tile shows for it. facets are the site\'s filter panel with its counts: a value whose param is "filters" goes in filters under its key (e.g. colourText, materialText, brand, quantityText, shapeText, instrumentTypeText), one whose param is "category_id" in category_id. price_range is the span of the site\'s price filter.';
const NEXT = "Send items[].ean to get_vidaxl_product for the specifications, the \"You save\" line where shown, every variant's EAN and the stock status per variant.";
const TIME = "Usually 3 to 15 s; allow 60 s.";
const SLOW = "Allow a client timeout of at least 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with vidaXL.";

const country = z.string().min(2).max(30).optional()
  .describe("The storefront: gb (vidaxl.co.uk, GBP, the default; uk is accepted), ie (vidaxl.ie, EUR), au (vidaxl.com.au, AUD) or ae (en.vidaxl.ae, AED). A link sets it by itself; leave it out then, or send the same one.");
const page = z.number().int().min(1).max(400).optional()
  .describe("Page number, 1 (default) to 400; 30 items a page.");
const sort = z.enum(SORTS).optional()
  .describe("recommended (the site's own order, the default), best_selling, price_asc, price_desc, newest, a_to_z or z_to_a.");
const filterValue = z.union([z.string().min(1).max(100), z.number(), z.array(z.union([z.string().min(1).max(100), z.number()])).max(10)]);
const filters = z.record(z.string(), filterValue).optional()
  .describe('The site\'s own filters: a facets[].key (e.g. colourText, materialText, brand, quantityText, shapeText, instrumentTypeText) to one facets[].values[].value or an array of up to 10, at most 5 keys, e.g. {"colourText": "Light Grey", "materialText": ["Plastic", "Polyester"]}. Several values of one key match any of them.');
const minPrice = z.number().min(0).max(1000000).optional()
  .describe("Lowest price in the storefront's currency, at most 2 decimals.");
const maxPrice = z.number().min(0).max(1000000).optional()
  .describe("Highest price in the storefront's currency, at most 2 decimals; above min_price.");

export function registerVidaxlTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/vidaxl/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_vidaxl",
    `One page of ${SITE} search results for keywords (a kind of item, a material, a colour, a size or an EAN): every item the results page lists with its EAN, SKU, name, price and the 30-day lowest price as shown, the site's labels, the variation chips, each colour swatch with its own EAN and price, and the category trail, plus the site's filters with their counts. Sorted by the site's own order (recommended), best sellers, price, newest or name, and narrowed by category, price range or the site's other filters (colour, material, brand, type, quantity, shape). ${MARKETS} Returns store, country, currency, site, query, ${LISTING_RETURNS}. ${LISTING_LIMITS} Where the site opens one of its categories for a keyword (e.g. sofa), the answer is that category's list with page_type category. A search that matches nothing is an empty answer (charged); a page past the last is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      query: z.string().min(1).max(150)
        .describe("Keywords as typed in the site's search box: a kind of item, a material, a colour, a size or an EAN, e.g. planter, garden bench or 8721364635661."),
      country,
      category_id: z.string().min(1).max(80).optional()
        .describe("A category id as the Categories filter gives it (facets[].values[].value where param is category_id, e.g. 721 for Pots & Planters): the search within that category."),
      page,
      sort,
      filters,
      min_price: minPrice,
      max_price: maxPrice,
    },
    post("search"),
  );

  server.tool(
    "get_vidaxl_category",
    `One category of ${SITE} (e.g. Sofas, Pots & Planters, Furniture) by its id or link: the items it lists with the same fields as search_vidaxl and the site's filters with their counts (sub-categories, colour, material, brand, type, quantity, style, price), sorted by the site's own order (recommended), best sellers, price, newest or name. ${MARKETS} Returns store, country, currency, site, ${LISTING_RETURNS}. ${LISTING_LIMITS} A sub-category is a Categories facet value: send it as category_id. An unknown category, or a page past the last, is a charged 404. ${NEXT} ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category_id: z.string().min(1).max(80).optional()
        .describe("A category id as a /g/<id>/ link, a product's breadcrumb[].category_id or the Categories filter gives it, e.g. 460 (Sofas), 721 (Pots & Planters) or 436 (Furniture). Send category_id or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A vidaXL category link on one of the four storefronts, e.g. https://www.vidaxl.co.uk/g/460/sofas (its storefront is used). Send url or category_id."),
      country,
      page,
      sort,
      filters,
      min_price: minPrice,
      max_price: maxPrice,
    },
    post("category"),
  );

  server.tool(
    "get_vidaxl_product",
    `One item of ${SITE} by EAN or link: name, SKU, product group, brand, colour, the price, the 30-day lowest price and the site's "You save" line as shown, the tax line, the site's product status and labels (e.g. Less than 3 left), condition, the delivery time and return period the page states, the Specifications list, the category trail, images, and every variant (colour, size, quantity in package) with its own EAN and the storefront's stock status per variant. ${MARKETS} Returns store, country, currency, site, ean, sku, product_group_id, name, url, brand, colour, price, lowest_price_30_days, saving_label, tax_label, unit_price_label, availability, in_stock, labels, condition, delivery_days {min, max}, return_days, details [{name, value}], features, breadcrumb [{name, category_id, url}], categories, images, variant_attributes [{key, name, values}], variant_count, variants [{ean, attributes, selected, in_stock}], notes. availability is the site's product status and in_stock follows it; saving_label is the site's own "You save" line, null where it shows none. variant_count is the site's own count; up to 200 variants are listed, the one asked for always among them; a variant's in_stock is null where the storefront does not give it. Each variant's price is its own call (send its ean). Ratings and reviews are not returned (the site shows none). An EAN the storefront does not sell is a charged 404. ${PRICES} ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      ean: z.string().min(13).max(30).optional()
        .describe("An EAN-13 as items[].ean, colour_swatches[].ean or variants[].ean gives it, e.g. 8721364635661. Send ean or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A vidaXL product link as items[].url gives it, e.g. https://www.vidaxl.co.uk/e/vidaxl-2-seater-folding-sofa-bed-black-124-x-71-x-78-cm-fabric/8721364635661.html (its storefront is used). Send url or ean."),
      country,
    },
    post("product"),
  );
}
