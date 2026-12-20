import { lookup } from "node:dns";
import { request } from "node:https";
import { BlockList, isIP, type LookupFunction } from "node:net";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";

// Anyone can send a URL as client_id, signed in or not, so this server fetches
// addresses strangers choose. It reaches public hosts only, follows no redirect,
// and reads a small body. The check sits inside the connection's own DNS lookup:
// the address checked is the address connected to.

const TIMEOUT_MS = 5000;
const MAX_BYTES = 64 * 1024;

const blocked = new BlockList();
for (const [net, bits] of [
  ["0.0.0.0", 8], ["10.0.0.0", 8], ["100.64.0.0", 10], ["127.0.0.0", 8], ["169.254.0.0", 16], ["172.16.0.0", 12],
  ["192.0.0.0", 24], ["192.0.2.0", 24], ["192.168.0.0", 16], ["198.18.0.0", 15], ["198.51.100.0", 24],
  ["203.0.113.0", 24], ["224.0.0.0", 4], ["240.0.0.0", 4],
] as const) blocked.addSubnet(net, bits, "ipv4");
// Public IPv6 is 2000::/3; documentation, 6to4 and Teredo inside it are not (the last two can carry a private IPv4).
for (const [net, bits] of [["2001:db8::", 32], ["2002::", 16], ["2001::", 32]] as const) blocked.addSubnet(net, bits, "ipv6");
const global6 = new BlockList();
global6.addSubnet("2000::", 3, "ipv6");

export function isPublicAddress(ip: string): boolean {
  const family = isIP(ip);
  if (family === 4) return !blocked.check(ip, "ipv4");
  if (family === 6) return global6.check(ip, "ipv6") && !blocked.check(ip, "ipv6");
  return false;
}

const publicLookup: LookupFunction = (host, options, done) => {
  lookup(host, { ...options, all: true }, (err, addresses) => {
    if (err) return done(err, "", 4);
    const first = addresses[0];
    if (!first || !addresses.every((a) => isPublicAddress(a.address))) {
      return done(Object.assign(new Error("not a public address"), { code: "EREFUSED" }), "", 4);
    }
    if (options.all) return (done as unknown as (e: null, a: typeof addresses) => void)(null, addresses);
    done(null, first.address, first.family);
  });
};

/** The URL as a fetchable client id, or null. An IP address skips the DNS lookup, so it is refused here. */
export function clientMetadataUrl(raw: string): URL | null {
  if (raw.length > 2048) return null;
  try {
    const url = new URL(raw);
    const host = url.hostname.replace(/^\[|\]$/g, "");
    return url.protocol === "https:" && !url.username && !url.password && !isIP(host) ? url : null;
  } catch {
    return null;
  }
}

function getJson(url: URL): Promise<unknown> {
  return new Promise((resolve, reject) => {
    const req = request(
      url,
      { headers: { Accept: "application/json" }, lookup: publicLookup, signal: AbortSignal.timeout(TIMEOUT_MS) },
      (res) => {
        // Also refuses every redirect.
        if (res.statusCode !== 200) return void req.destroy(new Error(`HTTP ${res.statusCode}`));
        const chunks: Buffer[] = [];
        let size = 0;
        res.on("data", (chunk: Buffer) => {
          size += chunk.length;
          if (size > MAX_BYTES) return void req.destroy(new Error("response too large"));
          chunks.push(chunk);
        });
        res.on("error", reject);
        res.on("end", () => {
          try {
            resolve(JSON.parse(Buffer.concat(chunks).toString("utf8")));
          } catch (err) {
            reject(err);
          }
        });
      }
    );
    req.on("error", reject);
    req.end();
  });
}

export async function fetchClientMetadata(
  clientIdUrl: string
): Promise<OAuthClientInformationFull | null> {
  const url = clientMetadataUrl(clientIdUrl);
  if (!url) return null;
  try {
    const meta = (await getJson(url)) as OAuthClientInformationFull | null;
    if (!meta?.client_id || !Array.isArray(meta.redirect_uris)) return null;
    if (meta.client_id !== clientIdUrl) return null;
    return meta;
  } catch {
    return null;
  }
}
