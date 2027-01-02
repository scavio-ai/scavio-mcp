/**
 * Ranks tools for a plain-language request. Word matching, no model and no
 * network call: every tool name and description is already specific, and the
 * site a user names decides most searches. Quality is measured, not assumed:
 * test/tool-search.test.ts holds requests taken from real usage.
 */
export interface SearchEntry {
  name: string;
  platform: string;
  title: string;
  description: string;
  params: readonly string[];
}

export interface PlatformInfo {
  key: string;
  /** Every way people write the site: key, display name, other names. */
  aliases: readonly string[];
}

const STOPWORDS = new Set(
  ("a an and any are as at be by can did do does for from get give has have how i in into is it its list look me my near of on or our " +
    "out per please pull s see show some that the their them there these this those to under up us using want was what when where which " +
    "who with you your data information info find fetch retrieve lookup details detail current latest scrape scraper api tool tools com www http https").split(" "),
);

/** Words that mean the same thing in a request and in our tool names. Keys and values are stems. */
const SYNONYMS = new Map<string, readonly string[]>(Object.entries({
  transcribe: ["transcript"], transcription: ["transcript"], caption: ["transcript"], subtitle: ["transcript"],
  stock: ["availability"], availability: ["stock"], available: ["availability", "stock"], inventory: ["stock", "availability"], pickup: ["availability", "stock"],
  cost: ["price"], pricing: ["price"], price: ["product"], spec: ["product"], asin: ["product"], item: ["product"], listing: ["item", "product"],
  sale: ["deal"], discount: ["deal"], promotion: ["deal"], special: ["deal"], offer: ["deal"], deal: ["special"], sold: ["sale"],
  rating: ["review"], feedback: ["review"], score: ["review"], reply: ["comment"], replie: ["comment"],
  follower: ["profile"], bio: ["profile"], profile: ["user"], account: ["user", "profile"], creator: ["user", "profile"], influencer: ["user"],
  post: ["video", "tweet"], upload: ["video"], song: ["music"], sound: ["music"], chart: ["trending"], popular: ["trending"], trend: ["trending"],
  salary: ["salarie"], pay: ["salarie"], employee: ["company"], email: ["enrich"], phone: ["enrich", "map"], contact: ["enrich"],
  shop: ["seller", "store"], merchant: ["seller"], vendor: ["seller", "supplier"], warehouse: ["store"], location: ["store"], branch: ["store"],
  interest: ["trend"], popularity: ["trend"], opinion: ["comment", "review"], saying: ["comment"], newest: ["post"],
  restaurant: ["business"],
  webpage: ["url", "extract"], page: ["url"], article: ["url", "extract"], markdown: ["url", "extract"], read: ["extract"], website: ["url"], sitemap: ["map"],
  serp: ["google"], ranking: ["google"], filing: ["sec"], worth: ["value"], history: ["price"], value: ["worth"], leaderboard: ["best"], bestseller: ["best"],
}));

/**
 * Subjects people ask for without naming a site, and the sites that answer them, best first. Two words
 * joined by a hyphen match only next to each other. weight is the first site's, 4 when left out.
 */
const TOPICS: readonly { words: string; platforms: string; strong?: boolean; weight?: number }[] = [
  // Strong: the subject decides the site even when another brand is named ("salaries at Amazon", "ads Nike runs").
  { words: "ad ads advertiser advertisers advertising advert adverts", platforms: "metaads googleads", strong: true },
  { words: "salary salaries payroll", platforms: "glassdoor", strong: true },
  { words: "traffic visits visitors pageviews", platforms: "similarweb", strong: true },
  { words: "comparison compare cheapest", platforms: "google" },
  { words: "home homes house houses apartment apartments condo realty mls property properties", platforms: "zillow realtor redfin trulia" },
  { words: "rent rental rentals renting", platforms: "zillow apartmentlist rentcom hotpads" },
  { words: "flat flats uk", platforms: "rightmove" },
  { words: "flight flights airfare airline hotel hotels lodging", platforms: "google booking expedia" },
  { words: "car cars vehicle vehicles suv truck trucks sedan dealership", platforms: "carscom cargurus autotrader carmax kbb" },
  { words: "job jobs hiring vacancy vacancies career careers", platforms: "indeed linkedin" },
  { words: "pay employer", platforms: "glassdoor" },
  // Above the 4 of a tool's own name: any delivery site with "restaurants" in a tool name would otherwise beat these.
  { words: "restaurant restaurants", platforms: "yelp google doordash ubereats", weight: 5.5 },
  { words: "food-delivery meal-delivery restaurant-delivery pizza-delivery takeout takeaway", platforms: "doordash ubereats talabat" },
  { words: "plumber plumbers dentist dentists business businesses local nearby leads", platforms: "google yelp" },
  { words: "email emails phone contact contacts enrich enrichment", platforms: "company google" },
  { words: "filing filings 10k 10q edgar", platforms: "sec" },
  { words: "tweet tweets retweet retweets retweeters", platforms: "x" },
  { words: "subreddit subreddits upvotes", platforms: "reddit" },
  { words: "tiktoker tiktokers", platforms: "tiktok" },
  { words: "asin", platforms: "amazon" },
  { words: "webpage website url urls sitemap article blog crawl markdown", platforms: "extract" },
  { words: "serp seo news trends trending shopping maps", platforms: "google" },
  { words: "pokemon mtg magic tcg card cards", platforms: "tcgplayer" },
  { words: "saas software", platforms: "g2 capterra" },
  { words: "sneaker sneakers", platforms: "stockx goat" },
];

/** Site names that are also everyday words: a mention is a hint, not proof. */
const COMMON_WORD_SITES = new Set(
  "target gap action coach canon brother x metro natura jumbo scan boots marks compass supreme goat reverb sec batch extract company otto next dell lg argos coles gemini discogs shopify scheels crocs revolve medium discourse gab worldmarket skechers pandora bose ralphlauren columbia".split(" "),
);

export function stem(word: string): string {
  if (word.length > 4 && word.endsWith("ies")) return `${word.slice(0, -3)}ie`;
  if (word.length > 4 && /(?:ss|x|ch|sh)es$/.test(word)) return word.slice(0, -2);
  if (word.length > 3 && word.endsWith("s") && !word.endsWith("ss")) return word.slice(0, -1);
  return word;
}

const words = (text: string): string[] =>
  text.toLowerCase().normalize("NFD").replace(/[\u0300-\u036f]/g, "").replace(/['\u2019]/g, "").replace(/&/g, " and ").split(/[^a-z0-9]+/).filter(Boolean);

const squash = (text: string): string => words(text).join("");

const tokens = (text: string): string[] => words(text).filter((w) => !STOPWORDS.has(w)).map(stem);

interface Indexed {
  entry: SearchEntry;
  weights: Map<string, number>;
  nameTokens: ReadonlySet<string>;
}

export interface SearchResult {
  hits: SearchEntry[];
  /** Sites the request names, most specific first. */
  platforms: string[];
}

export class ToolSearch {
  private readonly index: Indexed[];
  private readonly idf = new Map<string, number>();
  private readonly nameWords = new Set<string>();
  private readonly aliases = new Map<string, string>();
  private readonly topics = new Map<string, Map<string, number>>();
  private readonly strongTopics = new Map<string, Set<string>>();

  constructor(entries: readonly SearchEntry[], platforms: readonly PlatformInfo[], private readonly common: ReadonlySet<string>) {
    for (const p of platforms) for (const a of p.aliases) this.aliases.set(squash(a), p.key);
    for (const t of TOPICS) {
      for (const w of t.words.split(" ")) {
        const at = this.topics.get(stem(w)) ?? new Map<string, number>();
        t.platforms.split(" ").forEach((p, i) => at.set(p, Math.max(at.get(p) ?? 0, (t.weight ?? 4) - i * 0.5)));
        this.topics.set(stem(w), at);
        if (t.strong) this.strongTopics.set(stem(w), new Set(t.platforms.split(" ")));
      }
    }
    this.index = entries.map((entry) => {
      const weights = new Map<string, number>();
      const add = (text: string, weight: number) => {
        for (const t of new Set(tokens(text))) weights.set(t, Math.max(weights.get(t) ?? 0, weight));
      };
      const [lead, ...rest] = entry.description.split(/(?<=[.:;])\s/);
      add(rest.join(" "), 0.4);
      add(entry.params.join(" ").replaceAll("_", " "), 0.5);
      add(lead, 1.5);
      add(entry.title, 4);
      add(entry.name.replaceAll("_", " "), 4);
      return { entry, weights, nameTokens: new Set(tokens(entry.name.replaceAll("_", " "))) };
    });
    for (const { nameTokens } of this.index) for (const t of nameTokens) this.nameWords.add(t);
    const seen = new Map<string, number>();
    for (const { weights } of this.index) for (const t of weights.keys()) seen.set(t, (seen.get(t) ?? 0) + 1);
    for (const [t, n] of seen) this.idf.set(t, Math.log(1 + entries.length / n));
  }

  /** Sites named in the request. Longest name wins, so "tiktok shop" is not also "tiktok". */
  private sites(query: string): { keys: string[]; used: Set<string> } {
    const list = words(query);
    const keys: string[] = [];
    const used = new Set<string>();
    const taken = new Set<number>();
    for (let size = Math.min(5, list.length); size > 0; size--) {
      for (let i = 0; i + size <= list.length; i++) {
        const span = Array.from({ length: size }, (_, n) => i + n);
        if (span.some((n) => taken.has(n))) continue;
        const key = this.aliases.get(list.slice(i, i + size).join(""));
        if (!key) continue;
        span.forEach((n) => { taken.add(n); used.add(stem(list[n])); });
        if (!keys.includes(key)) keys.push(key);
      }
    }
    return { keys, used };
  }

  /** Keys of the sites a text names, e.g. "Home Depot and twitter". */
  sitesIn(text: string): string[] {
    return this.sites(text).keys;
  }

  search(query: string, limit: number, scope?: ReadonlySet<string>): SearchResult {
    const { keys, used } = this.sites(query);
    const asked = tokens(query).filter((t) => !used.has(t));
    const wanted = new Map<string, number>();
    const topics = new Map<string, number>();
    const strong = new Set<string>();
    for (const t of asked) {
      wanted.set(t, 1);
      for (const p of this.strongTopics.get(t) ?? []) strong.add(p);
    }
    for (const t of [...asked, ...asked.slice(1).map((next, i) => `${asked[i]}-${next}`)]) {
      for (const [p, w] of this.topics.get(t) ?? []) topics.set(p, Math.max(topics.get(p) ?? 0, w));
    }
    for (const t of asked) for (const s of SYNONYMS.get(t) ?? []) if (!wanted.has(s)) wanted.set(s, 0.5);
    // Words no tool is named after ("iphone", "sunscreen") are the thing to look for, so a search tool fits.
    const subjects = asked.filter((t) => !this.nameWords.has(t) && !SYNONYMS.has(t)).length;
    const certain = keys.some((k) => !COMMON_WORD_SITES.has(k));

    const scored: { entry: SearchEntry; score: number }[] = [];
    for (const { entry, weights, nameTokens } of this.index) {
      if (scope && !scope.has(entry.platform)) continue;
      let score = 0;
      for (const [t, w] of wanted) {
        // A word seen in one tool only is usually a brand or an example value, so rarity counts for little.
        const field = weights.get(t);
        if (field) score += w * field * Math.min(this.idf.get(t) ?? 0, 4);
      }
      if (keys.includes(entry.platform)) score += certain && COMMON_WORD_SITES.has(entry.platform) ? 10 : 30;
      else if (strong.has(entry.platform)) score += 32;
      else if (keys.length === 0) {
        score += (topics.get(entry.platform) ?? 0) * 3;
        if (this.common.has(entry.platform)) score += 1.5;
      }
      if (score <= 0) continue;
      if (nameTokens.has("search")) score += 4 + Math.min(subjects, 2) * 2;
      // Of two equal matches, the tool about one thing beats the one that qualifies it (product vs product reviews).
      for (const t of nameTokens) if (t !== "search" && !wanted.has(t) && !used.has(t)) score -= 1.2;
      scored.push({ entry, score });
    }
    scored.sort((a, b) => b.score - a.score || a.entry.name.length - b.entry.name.length);
    return { hits: scored.slice(0, limit).map((s) => s.entry), platforms: keys.filter((k) => !scope || scope.has(k)) };
  }
}
