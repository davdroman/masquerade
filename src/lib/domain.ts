import type { MaskedEmail } from "./types";

const IGNORED_PROTOCOLS = new Set([
  "chrome:",
  "chrome-extension:",
  "edge:",
  "about:",
  "moz-extension:",
  "file:",
  "view-source:",
  "data:",
  "javascript:",
]);

export interface TabSiteInfo {
  origin: string;
  domain: string;
}

/**
 * Strips protocol, path, port, and leading "www." to produce a normalized lowercase hostname.
 */
export function normalizeDomain(input: string): string {
  const trimmed = input.trim();
  if (!trimmed) return "";

  const schemeMatch = /^([a-zA-Z][a-zA-Z0-9+.-]*:)/.exec(trimmed);
  if (schemeMatch && IGNORED_PROTOCOLS.has(schemeMatch[1]!.toLowerCase())) {
    return "";
  }

  try {
    const withProtocol = /^[a-zA-Z][a-zA-Z0-9+.-]*:\/\//.test(trimmed)
      ? trimmed
      : `https://${trimmed}`;
    const parsed = new URL(withProtocol);
    if (IGNORED_PROTOCOLS.has(parsed.protocol)) {
      return "";
    }
    return parsed.hostname.toLowerCase().replace(/^www\./, "");
  } catch {
    return (
      trimmed
        .toLowerCase()
        .replace(/^https?:\/\//, "")
        .replace(/^www\./, "")
        .split(/[/?#]/)[0]
        ?.split(":")[0] ?? ""
    );
  }
}

/**
 * Extracts normalized origin & domain from a browser tab URL.
 * Returns null for non-http(s) URLs (like chrome://settings).
 */
export function extractTabSiteInfo(tabUrl?: string | null): TabSiteInfo | null {
  if (!tabUrl) return null;
  try {
    const parsed = new URL(tabUrl);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return null;
    }
    const domain = parsed.hostname.toLowerCase().replace(/^www\./, "");
    if (!domain) return null;
    return {
      origin: `${parsed.protocol}//${parsed.hostname.toLowerCase()}`,
      domain,
    };
  } catch {
    return null;
  }
}

/**
 * Checks whether a masked email's `forDomain` matches the current tab's domain.
 * Matches exact hostnames and direct subdomain relationships (e.g. login.github.com <-> github.com).
 */
export function matchesDomain(maskForDomain: string, tabDomain: string): boolean {
  const a = normalizeDomain(maskForDomain);
  const b = normalizeDomain(tabDomain);
  if (!a || !b) return false;
  if (a === b) return true;

  // Allow subdomain matching only when the shorter domain has at least two labels
  // (e.g. "github.com" matches "gist.github.com", avoiding matching bare TLDs).
  const [shorter, longer] = a.length <= b.length ? [a, b] : [b, a];
  const shorterLabels = shorter.split(".").filter(Boolean);
  if (shorterLabels.length < 2) return false;

  // Avoid matching common multi-part public suffixes like "co.uk"
  if (shorterLabels.length === 2 && shorterLabels[0]!.length <= 3 && shorterLabels[1]!.length === 2) {
    return false;
  }

  return longer.endsWith(`.${shorter}`);
}

/**
 * Multi-token case-insensitive search across email, domain, description, state, and account label.
 */
export function matchesSearchQuery(
  mask: MaskedEmail,
  rawQuery: string,
  accountLabel?: string,
  resolvedDomain?: string | null,
): boolean {
  const tokens = rawQuery
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  if (tokens.length === 0) return true;

  const haystack = [
    mask.email,
    mask.forDomain,
    resolvedDomain ?? "",
    mask.description,
    mask.state,
    mask.createdBy,
    accountLabel ?? "",
  ]
    .join(" ")
    .toLowerCase();

  return tokens.every((token) => haystack.includes(token));
}

const PREFIX_REGEX = /^[a-z0-9_]+$/;

/**
 * Validates Fastmail's `emailPrefix` rules:
 * optional; when provided, max 64 chars of lowercase ASCII letters, digits, or underscores.
 */
export function validateEmailPrefix(prefix: string): string | null {
  const trimmed = prefix.trim();
  if (!trimmed) return null;
  if (trimmed.length > 64) {
    return "Prefix must be 64 characters or fewer.";
  }
  if (!PREFIX_REGEX.test(trimmed)) {
    return "Prefix may only contain lowercase letters (a-z), numbers (0-9), and underscores (_).";
  }
  return null;
}

/**
 * Formats a clean display domain from a `forDomain` field (which might be a URL or bare host).
 */
export function displayDomain(forDomain: string): string {
  const normalized = normalizeDomain(forDomain);
  return normalized || forDomain.trim();
}
