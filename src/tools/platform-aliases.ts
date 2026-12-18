/** Other names people use for a site, on top of its key and display name. Used by search_tools. */
import { PLATFORM_KEYS, TITLE_WORDS } from "./index.js";
import type { PlatformInfo } from "../lib/tool-search.js";

const EXTRA: Record<string, readonly string[]> = {
  x: ["Twitter", "X.com"],
  google: ["Google Maps", "Google Shopping", "Google Trends", "Google News", "Google Flights", "Google Hotels", "Google AI Mode", "Google Search"],
  metaads: ["Meta Ads", "Meta Ad Library", "Facebook Ads", "Facebook Ad Library", "Instagram Ads"],
  googleads: ["Google Ads", "Google Ads Transparency", "Google Ads Transparency Center"],
  googleplay: ["Google Play Store", "Play Store"],
  appstore: ["Apple App Store", "iOS App Store"],
  sec: ["SEC EDGAR", "EDGAR"],
  companieshouse: ["Companies House"],
  alibaba1688: ["1688", "1688.com"],
  gap: ["Old Navy", "Banana Republic", "Athleta"],
  abercrombie: ["Hollister", "Abercrombie"],
  qvc: ["HSN"],
  kroger: ["Fred Meyer", "QFC"],
  albertsons: ["Safeway", "Vons"],
  spencers: ["Spirit Halloween"],
  pcexpress: ["Loblaws", "No Frills"],
  dicks: ["Dick's Sporting Goods"],
  bjs: ["BJ's Wholesale"],
  samsclub: ["Sam's"],
  hm: ["H&M"],
  bolcom: ["bol"],
  kbb: ["Kelley Blue Book"],
  carscom: ["Cars.com"],
  bestbuy: ["BestBuy"],
  wholefoods: ["Whole Foods Market"],
  cea: ["C&A"],
  rei: ["REI Co-op"],
  barnesandnoble: ["Barnes Noble"],
  mercadolibre: ["Mercado Livre"],
  realtor: ["Realtor.com"],
  booking: ["Booking.com"],
  rscomponents: ["RS"],
  bhphoto: ["B&H", "B&H Photo"],
  playstationdirect: ["PlayStation"],
  estatesales: ["EstateSales"],
  rdsaude: ["Drogasil", "Droga Raia"],
  boticario: ["Boticario", "Eudora"],
  leroymerlin: ["Leroy Merlin Brasil"],
  farmandfleet: ["Farm and Fleet"],
  hpstore: ["HP"],
  youtube: ["YT"],
  linkedin: ["LinkedIn Jobs"],
};

export const PLATFORM_INFO: readonly PlatformInfo[] = PLATFORM_KEYS.map((key) => ({
  key,
  aliases: [key, ...(TITLE_WORDS[key]?.split(/ ?[+/(] ?/).map((a) => a.replace(")", "")).filter(Boolean) ?? []), ...(EXTRA[key] ?? [])],
}));

for (const key of Object.keys(EXTRA)) if (!PLATFORM_KEYS.includes(key)) throw new Error(`[scavio-mcp] alias for unknown platform ${key}`);
