import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// Shapes mirror backend/src/routes/samsung.ts: the Samsung US Store, Samsung's own US online store (phones, tablets,
// watches, TVs, monitors, appliances), www.samsung.com/us, USD only. One tool, product, 1 credit; no keyword search and
// no category listings. Rules the backend enforces and zod here does not: url must be a Samsung US consumer product link
// (a buy page or a -sku- model page) or its path after /us/; a query or anchor on a link is dropped; business store links
// are a 400; model_code must be a Samsung model code (letters, digits, dashes). country is us only, so it is left out
// here. An unknown product, or a model_code the page does not list, is a charged 404. One backend time constant: TIME.
// No zod `.default()`: the MCP SDK would post a defaulted field on every call.

const SITE = "the Samsung US Store, Samsung's own US online store (phones, tablets, watches, TVs, monitors, appliances, storage)";
const MARKET = "The Samsung US Store (www.samsung.com/us), prices in USD; no other country.";
const PRICES =
  "Prices are as shown on samsung.com/us, before tax and trade-in: price is the model's current price and msrp the store's MSRP for it. Savings are never computed.";
const VARIANT = "{model_code, name, url, options, price, msrp, in_stock, badge, delivery_estimate}";
const TIME = "Usually 2 to 10 s; allow 45 s.";
const SLOW = "Allow a client timeout of at least 45 s.";
const CREDITS = "1 credit per call. Failed calls and refused inputs are not charged; a not-found is charged.";
const NOT_AFFILIATED = "Scavio is not affiliated with Samsung.";

export function registerSamsungTools(server: McpServer, getClient: () => ScavioClient) {
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      const data = await getClient().post(`/api/v1/samsung/${endpoint}`, params);
      return trimResponse(data);
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    "get_samsung_product",
    `One product of ${SITE} by its link: the model's code, name and family, current price and MSRP as listed, the store's stock flag, availability and price-valid-until date, the delivery estimate text (e.g. Get it by Dec. 16), the store's badge (only while the store shows it), key features, rating value and review count, the store's public sales banners shown today (offer text as shown, with their dates), breadcrumb, the page's options (e.g. Color, Carrier, Storage) and every model the page lists with its own code, link, options, price, MSRP, stock flag, badge and delivery text. Without model_code the answer is the model the link names; send model_code (variants[].model_code) with the same url to pick another colour, storage, carrier or size. An old model link that Samsung now sends to the current model answers that model with redirected true (requested_url is the link sent, page_url the page answered). ${MARKET} Returns store, country, currency, site, requested_url, url, page_url, redirected, model_code, name, family, price, msrp, in_stock, availability, price_valid_until, badge {text, starts, ends}, delivery_estimate, selected_options, image, key_features, rating {value, count}, banners [{text, starts, ends}], breadcrumb [{name, url}], options [{name, values}], variant_count, variants [${VARIANT}], notes. ${PRICES} Trade-in and financing appear only as the store's own banner text, never as the device price. Stock units, review texts, trade-in values and financing figures are not returned. There is no keyword search or category listing: look up a product by its link. An unknown product, or a model_code the page does not list, is a charged 404. ${TIME} ${SLOW} ${NOT_AFFILIATED} ${CREDITS}`,
    {
      url: z.string().min(4).max(1000)
        .describe("A Samsung US product link: a buy page (e.g. https://www.samsung.com/us/smartphones/galaxy-s26-ultra/buy/) or a model page (e.g. https://www.samsung.com/us/tvs/qled-tv/65-inch-neo-qled-4k-qn90h-sku-qn65qn90hafxza/), or its path after /us/ (e.g. smartphones/galaxy-s26-ultra/buy). variants[].url gives each model's own link."),
      model_code: z.string().min(4).max(40).optional()
        .describe("Optional: one of the models the page lists, as variants[].model_code gives it (e.g. SM-S948ULBAATT for another colour, storage or carrier). Without it the answer is the model the link names."),
    },
    post("product"),
  );
}
