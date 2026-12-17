// The Gemini Connected Apps endpoint (Google Connected Console). Bound to /gemini.
//
// Minimal set, not the /chatgpt one: the Connected Apps policy (read 2026-12-17)
// prohibits pass-through wrappers of other platforms' APIs and access that breaks a
// service's terms, flags servers with dozens of tools in review, and Google's own
// properties would be the platform under review. Plan: gtm/directories/native/01-gemini.md.
import { GEMINI_CLIENT_SOURCE } from "../lib/client.js";
import { reviewedMinimal } from "./toolsets.js";
import type { HostProfile } from "./types.js";

export const GEMINI_INSTRUCTIONS =
  "Scavio reads the public web for the signed-in Scavio account. It returns the content of a public web page as clean markdown or text, " +
  "maps every URL of a website, crawls a site or extracts a list of pages as one job, and finds a company's published contact details " +
  "(emails, phone numbers, social profiles, the owner or founder) from the company's own website. " +
  "Results contain only what the pages themselves publish. Each call spends credits from the user's Scavio plan; " +
  "crawls and batch extractions run as jobs that return an id to check later.";

export const gemini: HostProfile = {
  id: "gemini",
  clientSource: GEMINI_CLIENT_SOURCE,
  register: reviewedMinimal("Gemini"),
  instructions: GEMINI_INSTRUCTIONS,
};
