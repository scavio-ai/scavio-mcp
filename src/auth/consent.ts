// What the dashboard's consent page shows about the app asking for access.
//
// Anyone can register here under any name, and the code (then the API key) goes to
// the app's redirect address. So the page shows that address, and it reads it from
// this server by session id: the link to the page can be written by anyone.

export type ConsentInfo = {
  /** Chosen by the app itself. */
  client_name: string;
  /** Where the customer is sent with the code. */
  redirect_host: string;
  /** The app runs on the customer's own computer. */
  local: boolean;
  /** The address belongs to an app we know. */
  known: boolean;
};

// Sign-in addresses seen from the apps we list Scavio in. Exact hosts; any other
// app still connects, with a warning on the page.
const KNOWN_HOSTS = new Set([
  "claude.ai",
  "claude.com",
  "chatgpt.com",
  // Gemini: live, plus the sandbox and test hosts the Connected Apps docs list for review.
  "oauth-redirect.googleusercontent.com",
  "oauth-redirect-sandbox.googleusercontent.com",
  "oauth-redirect-test.googleusercontent.com",
  "www.perplexity.ai",
  "enterprise.perplexity.ai",
]);

const LOOPBACK = new Set(["localhost", "127.0.0.1", "[::1]"]);

export function displayName(client: unknown): string {
  return String((client as { client_name?: unknown } | undefined)?.client_name ?? "")
    .replace(/[^\w .()-]/g, "")
    .trim()
    .slice(0, 40);
}

export function consentInfo(clientName: string, redirectUri: string): ConsentInfo {
  const url = new URL(redirectUri);
  const local = LOOPBACK.has(url.hostname);
  return { client_name: clientName, redirect_host: url.host, local, known: url.protocol === "https:" && KNOWN_HOSTS.has(url.host) };
}
