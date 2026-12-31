import { z } from "zod";
import type { McpServer } from "@modelcontextprotocol/sdk/server/mcp.js";
import type { ScavioClient } from "../lib/client.js";
import { handleApiError } from "../lib/tool-error.js";
import { trimResponse } from "../lib/trim-response.js";

// US stores on one API shape: search, category, product, and at some also clearance, stores and store-stock. Mirrors
// backend/src/routes/us-stores.ts. The backend, not zod, checks that a product comes as url or product_id. No zod `.default()`: the MCP SDK would post it on every
// call. An input the store cannot use (a second page, a sort it does not have) is left out and the description says so.

interface Listing {
  credits: number;
  time: string;
  /** What one page holds, as a phrase. */
  size: string;
  /** Sorts beyond relevance. */
  sorts?: readonly [string, ...string[]];
  /** Last page the API takes; left out when there is only one. */
  maxPage?: number;
  /** False when the list shows no ratings. */
  rated?: false;
  /** Extra whole sentences. */
  note?: string;
}

/** An endpoint only some of the stores have. */
interface Extra {
  credits: number;
  time: string;
  note?: string;
}

interface UsStore {
  name: string;
  /** What the store sells. */
  sells: string;
  search: Listing;
  category: Listing & { example: string };
  product: { credits: number; time: string; url: string; id: string; rated?: false; note?: string };
  /** The store's online clearance list, answered as a category. With departments, one of them is required. */
  clearance?: Listing & { departments?: readonly [string, ...string[]] };
  stores?: Extra & { zip: string; maxRadius: number; defaultRadius: number };
  /** Stores by state or by a store's link, at a store without a search by ZIP. Answers at the stores endpoint. */
  storesByState?: Extra & { state: string; url: string };
  storeStock?: Extra & { zip: string; sku: string; storeId: string };
}

const PRICE = "price is what the store charges now, price_max the top of a range, regular_price the struck price.";
const FREE = "Failed calls and refused inputs are free; an empty list and a page the store no longer has are charged.";
const FREE_STOCK = "Failed calls and refused inputs are free; in_stock false is charged.";
const NM_PROMO = "promo_price is the price during the promotion named in badges, not the current price. The site shows no ratings.";
const LE_PROMO = "promo_price is the price with the store's current promo code, not the current price.";

export const US_STORES = {
  worldmarket: {
    name: "World Market", sells: "home decor, furniture, rugs, food and drink",
    search: { credits: 1, time: "5 to 20 s", size: "60 products a page", maxPage: 100, sorts: ["top_sellers", "newest", "rating", "price_asc", "price_desc"] },
    category: {
      credits: 1, time: "5 to 20 s", size: "60 products a page", maxPage: 100, sorts: ["top_sellers", "newest", "rating", "price_asc", "price_desc"],
      example: "c/rugs/rugs-by-style/wool-rugs", note: "A top category such as c/rugs lists its subcategories and no products.",
    },
    product: { credits: 1, time: "5 to 20 s", url: "https://www.worldmarket.com/p/bistro-distressed-wood-dining-chair-set-of-2-10360.html", id: "10360" },
  },
  skechers: {
    name: "Skechers", sells: "shoes, clothing and accessories",
    search: {
      credits: 1, time: "3 to 14 s", size: "24 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "biggest_discount", "price_asc", "price_desc"],
      note: "Words that match nothing are answered with other products.",
    },
    category: {
      credits: 1, time: "3 to 14 s", size: "24 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "biggest_discount", "price_asc", "price_desc"],
      example: "women/shoes",
    },
    product: {
      credits: 1, time: "3 to 14 s", url: "https://www.skechers.com/go-walk-arch-fit-2.0-sandal---exhilarate/140876_NAT.html", id: "140876_NAT",
      note: "product_id is the style and its color; variants are the sizes of that color.",
    },
  },
  pandora: {
    name: "Pandora", sells: "the jewelry store: jewelry and charms, not the music service",
    search: {
      credits: 1, time: "10 to 30 s", size: "28 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "price_asc", "price_desc"],
      note: "colors are the metals offered. Words that match nothing are answered with other products.",
    },
    category: {
      credits: 1, time: "10 to 30 s", size: "28 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "price_asc", "price_desc"],
      example: "charms/clips", note: "colors are the metals offered.",
    },
    product: { credits: 1, time: "2 to 20 s", url: "https://us.pandora.net/en/bracelets/bangles/pave-flower-charm-bangle/594481C01.html", id: "594481C01" },
  },
  bose: {
    name: "Bose", sells: "the bose.com store: headphones, speakers and soundbars; it does not control a speaker",
    search: {
      credits: 2, time: "3 to 27 s", size: "up to 46 products a page", maxPage: 50, sorts: ["name_asc", "name_desc"],
      note: "total is given on page 1 only, and a later page can repeat an accessory. No price sort.",
    },
    category: { credits: 2, time: "3 to 27 s", size: "30 products a page", maxPage: 50, sorts: ["name_asc", "name_desc"], example: "c/headphones", note: "No price sort." },
    product: {
      credits: 2, time: "3 to 27 s", url: "https://www.bose.com/p/headphones/bose-quietcomfort-headphones-2nd-gen/QC2G-HEADPHONEARN.html", id: "QC2G-HEADPHONEARN",
      note: "Only the color the page opens on has a price.",
    },
  },
  landsend: {
    name: "Lands' End", sells: "clothing, swimwear, outerwear and home",
    search: {
      credits: 1, time: "13 to 30 s", size: "the first 96 matches by relevance", rated: false,
      note: "No second page and no other order: use get_landsend_category to page and sort. Ratings and promo_price come from category and product only. Words that match nothing are answered with other products.",
    },
    category: {
      credits: 1, time: "10 to 60 s", size: "48 products a page", maxPage: 100, sorts: ["newest", "price_asc", "price_desc", "biggest_discount", "top_rated"],
      example: "shop/new-arrivals/S-013-xec", note: LE_PROMO,
    },
    product: {
      credits: 1, time: "10 to 60 s", url: "https://www.landsend.com/products/mens-super-t-long-sleeve-t-shirt/id_130670", id: "130670",
      note: `${LE_PROMO} A product with nothing left to buy has no price and no variants.`,
    },
  },
  neimanmarcus: {
    name: "Neiman Marcus", sells: "designer clothing, shoes, handbags and beauty",
    search: {
      credits: 1, time: "7 to 47 s", size: "60 products a page", rated: false, maxPage: 200, sorts: ["best_sellers", "newest", "price_asc", "price_desc"],
      note: `${NM_PROMO} Misspelled words are corrected.`,
    },
    category: {
      credits: 1, time: "7 to 47 s", size: "120 products a page", rated: false, maxPage: 200, sorts: ["best_sellers", "newest", "price_asc", "price_desc"],
      example: "c/sale-all-sale-cat56750744", note: NM_PROMO,
    },
    product: {
      credits: 2, time: "2 to 12 s", url: "https://www.neimanmarcus.com/p/cinq-a-sept-emin-stripe-sleeveless-a-line-midi-dress-prod288030125", id: "prod288030125", rated: false,
      note: "promo_price is the price during a running promotion, not the current price. The site shows no ratings.",
    },
  },
  ralphlauren: {
    name: "Ralph Lauren", sells: "clothing, shoes, accessories and home",
    search: { credits: 2, time: "7 to 31 s", size: "30 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "price_asc", "price_desc", "top_rated"] },
    category: {
      credits: 2, time: "8 to 31 s", size: "30 products a page", maxPage: 100, sorts: ["best_sellers", "newest", "price_asc", "price_desc", "top_rated"],
      example: "men-clothing-hoodies-sweatshirts", note: "relevance is the store's top sellers here.",
    },
    product: {
      credits: 2, time: "8 to 40 s", url: "https://www.ralphlauren.com/men-clothing-sweatshirts/luxury-jersey-quarter-zip-pullover/462516.html", id: "462516",
      note: "variants are the sizes of the color the page opens on; colors lists all of them. A collection's price is the range over its pieces, and a piece made to order has no price or variants.",
    },
  },
  columbia: {
    name: "Columbia", sells: "Columbia Sportswear: outerwear, clothing and shoes",
    search: {
      credits: 2, time: "3 to 24 s", size: "the first 47 products of the chosen order", sorts: ["newest", "price_asc", "price_desc", "top_rated"],
      note: "No second page: use sort_by or a category to reach others.",
    },
    category: {
      credits: 2, time: "3 to 24 s", size: "the first 47 products of the chosen order", sorts: ["newest", "price_asc", "price_desc", "top_rated"],
      example: "c/womens-jackets", note: "No second page: use sort_by or a subcategory to reach others.",
    },
    product: { credits: 2, time: "3 to 24 s", url: "https://www.columbia.com/p/womens-powder-lite-ii-hooded-jacket-2089391.html", id: "2089391" },
  },
  bootbarn: {
    name: "Boot Barn", sells: "western and work boots, clothing and hats",
    search: {
      credits: 2, time: "2 to 13 s", size: "24 products a page", rated: false, maxPage: 250, sorts: ["best_sellers", "newest", "price_asc", "price_desc"],
      note: "Words that match nothing are answered with loose matches.",
    },
    category: {
      credits: 2, time: "2 to 13 s", size: "48 products a page", rated: false, maxPage: 250, example: "mens/boots-shoes",
      sorts: ["best_sellers", "newest", "featured", "customer_favorites", "price_asc", "price_desc"],
    },
    product: {
      credits: 2, time: "2 to 13 s", url: "https://www.bootbarn.com/ariat-mens-booker-chelsea-boots---square-toe/2000293990.html", id: "2000293990",
      note: "variants are the sizes, each with its sku and online_quantity, how many are left online. The rating comes without a review count.",
    },
    clearance: {
      credits: 2, time: "2 to 13 s", size: "48 products a page", rated: false, maxPage: 250,
      sorts: ["best_sellers", "newest", "featured", "customer_favorites", "price_asc", "price_desc"],
      note: "Markdowns made only inside one store are not on the website and not returned.",
    },
    stores: { credits: 2, time: "2 to 13 s", zip: "84045", maxRadius: 500, defaultRadius: 100 },
    storeStock: {
      credits: 2, time: "2 to 13 s", zip: "84045", sku: "36459600037", storeId: "0287",
      note: "By zip: up to 5 of the nearest stores that have the size. By store_id: that store alone. in_stock false means no store was listed: Boot Barn does not tell a sold-out size from an unknown sku or store number.",
    },
  },
  sportsmans: {
    name: "Sportsman's Warehouse", sells: "camping, fishing, hunting and shooting gear, clothing and footwear",
    search: {
      credits: 1, time: "4 to 20 s, at times 40 s or more", size: "46 products a page", maxPage: 200, sorts: ["top_rated", "price_asc", "price_desc", "sale", "newest"],
      note: "Words that match nothing are answered with loose matches.",
    },
    category: {
      credits: 1, time: "4 to 20 s, at times 40 s or more", size: "46 products a page", maxPage: 200, sorts: ["top_rated", "price_asc", "price_desc", "sale", "newest"],
      example: "camping-gear-supplies/tents-shelters/tents/c/cat100834",
      note: "A top category such as camping-gear-supplies/c/cat100829 lists its subcategories and no products.",
    },
    product: {
      credits: 1, time: "4 to 20 s, at times 40 s or more", id: "p201543",
      url: "https://www.sportsmans.com/footwear-outdoor-casual-men-women-youth/mens-winter-boots/tamarack-mens-tundra-ii-waterproof-winter-boots/p/p201543",
      note: "product_id also takes one size's sku, e.g. 1526390: that size alone, with its original price. Each variant has sku, price, availability, upc and clearance (true when the store marks that size as clearance). With several sizes regular_price is null. Stock is the website's, without quantities.",
    },
    clearance: {
      credits: 1, time: "4 to 20 s, at times 40 s or more", size: "46 products a page", maxPage: 200, sorts: ["top_rated", "price_asc", "price_desc", "sale", "newest"],
      departments: ["ammo", "guns", "optics", "gun_safes", "shooting", "hunting", "archery", "fishing", "clothing", "camo", "footwear", "camping", "cooking", "knives_tools", "electronics", "boating"],
      note: "Markdowns made only inside one store are not on the website and not returned.",
    },
    storesByState: { credits: 1, time: "4 to 20 s, at times 40 s or more", state: "UT", url: "https://stores.sportsmans.com/sportsmans-warehouse/us/ut/saratoga-springs/851-n.-redwood-rd" },
  },
} satisfies Record<string, UsStore>;

export type UsStoreKey = keyof typeof US_STORES;

const cost = (credits: number, time: string, free = FREE) => `${credits} ${credits === 1 ? "credit" : "credits"}. ${free} Usually ${time}; allow 100 s.`;
const sentences = (...parts: (string | undefined)[]) => parts.filter(Boolean).join(" ");

const listFields = ({ sorts, maxPage }: Listing) => ({
  ...(sorts ? { sort_by: z.enum(["relevance", ...sorts]).optional().describe("Sort order. Defaults to relevance.") } : {}),
  ...(maxPage ? { page: z.number().int().min(1).max(maxPage).optional().describe(`Page, 1 to ${maxPage}. Defaults to 1.`) } : {}),
});

/** Stores answer a ZIP that does not exist too, so the description asks for a check. */
const zipField = (name: string, example: string) =>
  z.string().regex(/^\d{5}$/).describe(`5-digit US ZIP code, e.g. ${example}. Check it first: ${name} answers a ZIP that does not exist with stores from somewhere else.`);

export const registerUsStoreTools = (key: UsStoreKey) => (server: McpServer, getClient: () => ScavioClient) => {
  const { name, sells, search, category, product, clearance, stores, storesByState, storeStock }: UsStore = US_STORES[key];
  const post = (endpoint: string) => async (params: Record<string, unknown>) => {
    try {
      return trimResponse(await getClient().post(`/api/v1/${key}/${endpoint}`, params));
    } catch (err) {
      return handleApiError(err);
    }
  };

  server.tool(
    `search_${key}`,
    sentences(
      `Search the ${name} US store (${sells}). Returns ${search.size}, with the total: name, brand, prices in USD, colors, badges, image and link${search.rated === false ? "" : ", and rating where the list shows it"}.`,
      PRICE, search.note, cost(search.credits, search.time),
    ),
    { query: z.string().min(1).max(100).describe("Search words."), ...listFields(search) },
    post("search"),
  );

  server.tool(
    `get_${key}_category`,
    sentences(
      `Products of one ${name} category (US store), by link or path. Returns ${category.size}, with the total, breadcrumb and subcategories; product fields as in search_${key}.`,
      PRICE, category.note, cost(category.credits, category.time),
    ),
    {
      category: z.string().min(1).max(500)
        .describe(`Category link, or its path as subcategories[].path or breadcrumb[].path gives it, e.g. ${category.example}.`),
      ...listFields(category),
    },
    post("category"),
  );

  server.tool(
    `get_${key}_product`,
    sentences(
      `One ${name} product (US store) by link or id: prices in USD, availability, description, features, images, colors${product.rated === false ? "" : ", rating"} and every variant the page lists. Send url or product_id.`,
      PRICE, product.note, storeStock ? `No review texts. For store stock send variants[].sku to get_${key}_store_stock.` : "No review texts and no store stock.", cost(product.credits, product.time),
    ),
    {
      url: z.string().min(1).max(2000).optional().describe(`Product link, e.g. ${product.url}.`),
      product_id: z.string().min(1).max(80).optional().describe(`Instead of url: product_id from search or category, e.g. ${product.id}.`),
    },
    post("product"),
  );

  if (clearance) {
    server.tool(
      `get_${key}_clearance`,
      sentences(
        `${clearance.departments ? `One department (${clearance.departments.join(", ")}) of the ${name}` : `The ${name}`} online clearance list (US store). Returns ${clearance.size}, with the total and subcategories; product fields as in search_${key}.`,
        PRICE, clearance.note, clearance.departments ? undefined : `For one kind of clearance send its subcategories[].path to get_${key}_category.`, cost(clearance.credits, clearance.time),
      ),
      {
        ...(clearance.departments ? { department: z.enum(clearance.departments).describe("Clearance department.") } : {}),
        ...listFields(clearance),
      },
      post("clearance"),
    );
  }

  if (stores) {
    server.tool(
      `get_${key}_stores`,
      sentences(
        `${name} stores near a US ZIP code, nearest first: store_id, name, address, phone, coordinates, hours by day and distance in miles.`,
        stores.note, cost(stores.credits, stores.time),
      ),
      {
        zip: zipField(name, stores.zip),
        radius_miles: z.number().int().min(1).max(stores.maxRadius).optional()
          .describe(`How far to look, 1 to ${stores.maxRadius} miles. Defaults to ${stores.defaultRadius}.`),
      },
      post("stores"),
    );
  }

  if (storesByState) {
    server.tool(
      `get_${key}_stores`,
      sentences(
        `The ${name} stores of a US state, or one store by its link. By state: city and link of each store only. By url: that store's address, ZIP code, phone, coordinates and opening hours. Send state or url, not both; there is no search by ZIP code.`,
        storesByState.note, cost(storesByState.credits, storesByState.time),
      ),
      {
        state: z.string().regex(/^[A-Za-z]{2}$/).optional().describe(`Two-letter US state code, e.g. ${storesByState.state}.`),
        url: z.string().min(1).max(500).optional().describe(`Instead of state: one store's link, as stores[].url gives it, e.g. ${storesByState.url}.`),
      },
      post("stores"),
    );
  }

  if (storeStock) {
    server.tool(
      `get_${key}_store_stock`,
      sentences(
        `How many of one size ${name} stores have: in_stock and the stores with the quantity in each, address and distance. One sku per call, with zip or store_id, not both.`,
        storeStock.note, cost(storeStock.credits, storeStock.time, FREE_STOCK),
      ),
      {
        sku: z.string().min(1).max(20).describe(`One size of a product: variants[].sku of get_${key}_product, e.g. ${storeStock.sku}.`),
        zip: zipField(name, storeStock.zip).optional(),
        store_id: z.string().min(1).max(10).optional().describe(`Instead of zip: store_id of get_${key}_stores, e.g. ${storeStock.storeId}.`),
      },
      post("store-stock"),
    );
  }
};
