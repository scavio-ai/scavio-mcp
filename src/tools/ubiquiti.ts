import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/ubiquiti.ts: the Ubiquiti Store (Ubiquiti's own online store: UniFi Wi-Fi, switching,
// cloud gateways, cameras, door access, accessories), ten regional stores (UBIQUITI_COUNTRIES): us (default), ca, uk,
// eu, jp, br, mx, sg, tw, me, each in its own currency (USD, CAD, GBP, EUR, JPY, BRL, MXN, SGD, TWD, AED); language en
// everywhere, plus ja (jp), pt (br), es (mx), zh (tw), the local language the default in those four. Credits
// (ubiquitiCreditCost): search 2 for the whole store (the seven top-level categories), 1 with category; category 1;
// product 1. search: limit default 50 (UBIQUITI_SEARCH_LIMIT), at most 100 (UBIQUITI_SEARCH_MAX_LIMIT); at most 10
// words. Rules the backend enforces and zod here does not: country and language aliases (gb = uk, ae = me, pt-br ...);
// a language the store does not offer is a 400; category is a slug or a store category link; product takes url or slug
// (url wins); a country or language that disagrees with a link is a 400. An unknown category or slug is a charged 404.
// One backend time constant: TIME. No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "the Ubiquiti Store (Ubiquiti's own online store)";
const MARKETS =
  "Ten regional stores: us (default, USD), ca (CAD), uk (GBP), eu (EUR), jp (JPY), br (BRL), mx (MXN), sg (SGD), tw (TWD) and me (Middle East, AED), each in its own currency. English in every store; jp also Japanese, br Portuguese, mx Spanish and tw Chinese (the default in those four). The br, mx, sg and tw answers carry the store's tax flags (tax_included, tax_rate).";
const PRICES =
  "Prices are as shown on the Ubiquiti Store to a visitor who is not signed in: price is the price shown, price_with_surcharges the price the store shows with its surcharges included (surcharge_types names them, e.g. Memory or Tariff) and regular_price the struck price the store shows (null when it shows none). Savings and surcharge amounts are never computed. Coming-soon items carry null prices.";
const STATUS =
  "status is the store's own state (available, sold_out, coming_soon); sold_out_at and back_in_stock_eta are the dates the store shows for a variant (null when none is shown). Online store only: a status, never units in stock.";
const VARIANT =
  "{sku, title, options, status, price, price_with_surcharges, regular_price, sold_out_at, back_in_stock_eta, pre_order_launch_date, early_access, quantity_offers [{percent, min_quantity, max_quantity}]}";
const ITEM =
  "{slug, url, title, short_title, name, sku, summary, collection, category, subcategory, status, price, price_with_surcharges, regular_price, surcharge_types, tax_included, tax_rate, image, features, overview [{name, value}], variant_count, variants [" + VARIANT + "]}";
const TIME = "Usually 3 to 15 s; allow 60 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const SEARCH_CREDITS = "2 credits per call for a search of the whole store, 1 with category. Failed calls and refused inputs are not charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Ubiquiti.";

const country = z.string().min(2).max(12).optional()
  .describe("The store: us (default), ca, uk, eu, jp, br, mx, sg, tw or me (Middle East), each in its own currency. With a category or product link, the link's store is used; leave it out or send that store.");
const language = z.string().min(2).max(10).optional()
  .describe("en in every store; jp also ja, br pt, mx es and tw zh (the default in those four). Leave it out for the store's default. Product names stay as the store writes them; descriptions follow the language.");

export function registerUbiquitiTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/ubiquiti/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "search_ubiquiti",
    `The products of ${SITE} that match some words: a model or SKU (e.g. U7-Pro, USW-Flex-Mini, UDM-Pro-Max) or product words (e.g. wifi 7 outdoor, poe switch 24, doorbell), matched against the product name, model, SKUs, short description, collection and the store's feature tags (each word a whole word or its start). Without category every product the store lists in its seven top-level categories is searched (Wi-Fi, switching, cloud gateways, physical security, door access, integrations, accessories); with category only that category or section. Items come in match order (an exact model or SKU first, then the store's own category order), each with its prices, surcharge types, status and every variant with its prices, status, sold-out time, back-in-stock date and quantity offers as shown. ${MARKETS} Returns store, country, language, currency, query, category, no_match, products_searched, total, count, limit, items [${ITEM}], categories [{id, count}], notes. total is the number of matching products; categories gives the matches per top-level category. Words that match nothing answer no_match true with no items (charged). Send items[].slug to get_ubiquiti_product for the full spec sheet. ${PRICES} ${STATUS} ${TIME} ${NOT_AFFILIATED} ${SEARCH_CREDITS}`,
    {
      query: z.string().min(1).max(100)
        .describe("Words to match (at most 10): a model or SKU, e.g. U7-Pro, usw-flex-mini, UDM-Pro-Max, or product words, e.g. access point wifi 7, poe switch 24, doorbell."),
      category: z.string().min(1).max(300).optional()
        .describe("Search one category or section only (1 credit instead of 2): a slug as categories[].id or subcategories[].id gives it, e.g. all-wifi, all-switching, all-cloud-gateways, all-physical-security, all-door-access, all-integrations, accessories-cables-dacs or wifi-outdoor, or a category link such as https://store.ui.com/us/en/category/all-wifi. Leave it out to search the whole store."),
      limit: z.number().int().min(1).max(100).optional()
        .describe("How many matching items to return, 1 to 100 (default 50); total is always the full number of matches."),
      country,
      language,
    },
    post("search"),
  );

  server.tool(
    "get_ubiquiti_category",
    `Every product of a category of ${SITE} in the store's order: a top-level category (all-wifi, all-switching, all-cloud-gateways, all-physical-security, all-door-access, all-integrations, accessories-cables-dacs) or one of its sections (e.g. wifi-flagship, switching-utility, physical-security-nvr), by slug or category link. Each item with the section it is listed in, its prices, surcharge types, status, headline specs (overview) and every variant with its prices, status, sold-out time, back-in-stock date and quantity offers as shown, plus the page's sections with their product counts. ${MARKETS} Returns store, country, language, currency, category, section (true when the slug is a section of a larger page), total, count, items [${ITEM}], subcategories [{id, count}], notes. Send a subcategories[].id as category for that section only; send items[].slug to get_ubiquiti_product for the full spec sheet. An unknown category is a charged 404. ${PRICES} ${STATUS} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      category: z.string().min(1).max(300)
        .describe("A category slug: all-wifi, all-switching, all-cloud-gateways, all-physical-security, all-door-access, all-integrations or accessories-cables-dacs, a section as subcategories[].id gives it (e.g. wifi-flagship, switching-utility, physical-security-nvr), or a category link such as https://store.ui.com/us/en/category/all-wifi (the store is read from the link)."),
      country,
      language,
    },
    post("category"),
  );

  server.tool(
    "get_ubiquiti_product",
    `One product page of ${SITE} by its slug or link: name, model, SKU, line (UniFi, UISP, AmpliFi), type, category, description and key features, prices, surcharge types, tax flags, status, options and every variant with its prices, status, sold-out time, back-in-stock date, pre-order date and quantity offers as shown, the full spec sheet, documents and datasheet, the UI Care add-on with its price, add-on accessories with their prices, linked products, the other regional stores that list the product (with its slug there) and images. ${MARKETS} Returns store, country, language, currency, slug, url, title, short_title, name, sku, summary, description, key_features, line, type, collection, category {id, name}, subcategory, status, price, price_with_surcharges, regular_price, surcharge_types, tax_included, tax_rate, image, features, options [{name, values}], variant_count, variants [${VARIANT}], specs [{section, group, name, value, note}], documents [{type, url}], datasheet, ui_care [{title, sku, price, status, applies_to_skus}], accessories [{slug, url, title, sku, status, price, price_with_surcharges}], linked_products [{slug, url, name, status, variants}], other_stores [{country, slug}], images, notes. An old slug answers the product under its current slug, with a note. Reviews are not offered (the store has none). An unknown slug is a charged 404. ${PRICES} ${STATUS} ${TIME} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      slug: z.string().min(1).max(120).optional()
        .describe("A product slug as items[].slug gives it (the last part of its store link), e.g. e7, u7-pro, udm-pro-max. Send slug or url."),
      url: z.string().min(20).max(1000).optional()
        .describe("A Ubiquiti Store product link as items[].url gives it, e.g. https://store.ui.com/us/en/products/u7-pro (the store and language are read from the link)."),
      country,
      language,
    },
    post("product"),
  );
}
