import { createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import type { OAuthClientInformationFull } from "@modelcontextprotocol/sdk/shared/auth.js";
import type { OAuthRegisteredClientsStore } from "@modelcontextprotocol/sdk/server/auth/clients.js";
import { fetchClientMetadata } from "./cimd.js";
import { env } from "../lib/env.js";

type AuthCodeData = {
  apiKey: string;
  codeChallenge: string;
  redirectUri: string;
  clientId: string;
  expiresAt: number;
};

type PendingSession = {
  clientId: string;
  /** As shown on the consent page. */
  clientName: string;
  redirectUri: string;
  state?: string;
  codeChallenge: string;
  scopes: string[];
  expiresAt: number;
};

const AUTH_CODE_TTL = 5 * 60 * 1000;      // 5 min
const SESSION_TTL = 10 * 60 * 1000;       // 10 min
const CLIENT_CACHE_TTL = 60 * 60 * 1000;  // 1 hour

// Anyone can start a sign-in or register a client, so each store has a ceiling.
// Past it the oldest entry goes; with the body limit in routes.ts that bounds
// what strangers can make this process remember.
const MAX_CODES = 5_000;
const MAX_SESSIONS = 5_000;
const MAX_CLIENTS = 500;

/** Adds an entry, then drops what is over the ceiling, oldest first (a Map keeps insertion order). */
function remember<T>(map: Map<string, T>, key: string, value: T, max: number): void {
  map.delete(key);
  map.set(key, value);
  for (const oldest of map.keys()) {
    if (map.size <= max) break;
    map.delete(oldest);
  }
}

/** Drops expired entries. Every entry of one store lives equally long, so the oldest expire first. */
function dropExpired<T extends { expiresAt: number }>(map: Map<string, T>): void {
  const now = Date.now();
  for (const [key, value] of map) {
    if (value.expiresAt >= now) break;
    map.delete(key);
  }
}

export class AuthCodeStore {
  private codes = new Map<string, AuthCodeData>();

  generate(data: Omit<AuthCodeData, "expiresAt">): string {
    const code = randomBytes(32).toString("hex");
    dropExpired(this.codes);
    remember(this.codes, code, { ...data, expiresAt: Date.now() + AUTH_CODE_TTL }, MAX_CODES);
    return code;
  }

  consume(code: string): AuthCodeData | null {
    const data = this.codes.get(code);
    if (!data) return null;
    this.codes.delete(code);
    if (data.expiresAt < Date.now()) return null;
    return data;
  }
}

export class PendingSessionStore {
  private sessions = new Map<string, PendingSession>();

  create(data: Omit<PendingSession, "expiresAt">): string {
    const id = randomBytes(24).toString("hex");
    dropExpired(this.sessions);
    remember(this.sessions, id, { ...data, expiresAt: Date.now() + SESSION_TTL }, MAX_SESSIONS);
    return id;
  }

  /** Reads a live session without using it up. */
  peek(id: string): PendingSession | null {
    const data = this.sessions.get(id);
    return data && data.expiresAt >= Date.now() ? data : null;
  }

  consume(id: string): PendingSession | null {
    const data = this.sessions.get(id);
    if (!data) return null;
    this.sessions.delete(id);
    if (data.expiresAt < Date.now()) return null;
    return data;
  }
}

/**
 * A signed client_id carries only what the server reads back later: the redirect URIs
 * (checked at /authorize) and the client name (shown on the consent page, capped).
 * Short keys keep a typical id under 255 characters. Everything else a client sends
 * is echoed in the registration response but not kept.
 */
const MAX_NAME = 64;

/** Above this the metadata is not packed into the id; the client gets a memory-only id as before. */
const MAX_SIGNED_PAYLOAD = 4096;
const SIGNED_PREFIX = "scavio_c1.";

/**
 * Dynamic client registrations.
 *
 * A registered client_id is self-contained: the client's metadata, signed with
 * MCP_AUTH_SECRET, so it still resolves after a restart. Before 2026-12-17 ids
 * were random and kept only in memory, so every deploy wiped them and any app
 * that cached its id (Gemini caches one per app) got "Unknown client_id" at
 * /authorize until the user removed and re-added Scavio.
 *
 * Old random ids (scavio_<hex>) still resolve from the memory cache until the
 * next restart; URL ids (client ID metadata documents) are fetched as before.
 */
export class ClientStore implements OAuthRegisteredClientsStore {
  private clients = new Map<string, { client: OAuthClientInformationFull; cachedAt: number }>();
  private readonly key: Buffer | null;

  constructor(secret: string | undefined = env.MCP_AUTH_SECRET) {
    // Own key per purpose, so a client id can never verify as another signed value.
    this.key = secret ? createHmac("sha256", secret).update("scavio-mcp dcr client_id v1").digest() : null;
  }

  async getClient(clientId: string): Promise<OAuthClientInformationFull | undefined> {
    // Check cache first
    const cached = this.clients.get(clientId);
    if (cached && cached.cachedAt + CLIENT_CACHE_TTL > Date.now()) {
      return cached.client;
    }

    // Signed id: the registration travels in the id itself.
    if (clientId.startsWith(SIGNED_PREFIX)) {
      return this.decode(clientId);
    }

    // CIMD: if client_id is a URL, fetch metadata from it
    if (clientId.startsWith("https://")) {
      const meta = await fetchClientMetadata(clientId);
      if (meta) {
        remember(this.clients, clientId, { client: meta, cachedAt: Date.now() }, MAX_CLIENTS);
        return meta;
      }
    }

    return cached?.client;
  }

  async registerClient(
    client: Omit<OAuthClientInformationFull, "client_id" | "client_id_issued_at">
  ): Promise<OAuthClientInformationFull> {
    const issuedAt = Math.floor(Date.now() / 1000);
    const signedId = this.encode(client, issuedAt);
    const clientId = signedId ?? `scavio_${randomBytes(16).toString("hex")}`;
    const full: OAuthClientInformationFull = {
      ...client,
      client_id: clientId,
      client_id_issued_at: issuedAt,
    };
    // A signed id carries its own registration; only the others need remembering.
    if (!signedId) remember(this.clients, clientId, { client: full, cachedAt: Date.now() }, MAX_CLIENTS);
    return full;
  }

  private sign(payload: string): string {
    // 128-bit tag: ample for an id that only names redirect URIs, and keeps the id short.
    return createHmac("sha256", this.key!).update(payload).digest().subarray(0, 16).toString("base64url");
  }

  private encode(client: Record<string, unknown>, issuedAt: number): string | null {
    if (!this.key) return null;
    const kept: { r: unknown; n?: string; t: number } = { r: client.redirect_uris, t: issuedAt };
    if (typeof client.client_name === "string" && client.client_name) kept.n = client.client_name.slice(0, MAX_NAME);
    const payload = Buffer.from(JSON.stringify(kept)).toString("base64url");
    if (payload.length > MAX_SIGNED_PAYLOAD) return null;
    return `${SIGNED_PREFIX}${payload}.${this.sign(payload)}`;
  }

  private decode(clientId: string): OAuthClientInformationFull | undefined {
    if (!this.key) return undefined;
    const body = clientId.slice(SIGNED_PREFIX.length);
    const dot = body.lastIndexOf(".");
    if (dot <= 0) return undefined;
    const payload = body.slice(0, dot);
    const expected = Buffer.from(this.sign(payload));
    const actual = Buffer.from(body.slice(dot + 1));
    if (expected.length !== actual.length || !timingSafeEqual(expected, actual)) return undefined;
    try {
      const { r, n, t } = JSON.parse(Buffer.from(payload, "base64url").toString()) as { r?: unknown; n?: unknown; t?: unknown };
      if (!Array.isArray(r) || !r.every((u) => typeof u === "string")) return undefined;
      const client: OAuthClientInformationFull = { redirect_uris: r as string[], client_id: clientId };
      if (typeof n === "string") client.client_name = n;
      if (typeof t === "number") client.client_id_issued_at = t;
      return client;
    } catch {
      return undefined;
    }
  }
}
