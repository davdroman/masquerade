import { supportsLocalFaviconEndpoint } from "./browser";

/**
 * Privacy-first favicon resolution:
 * 1. On Chrome, checks Chrome's local `/_favicon/` cache first (zero network requests) and detects
 *    Chrome's generic uncached globe placeholder against a guaranteed-uncached probe URL.
 * 2. On Firefox, seeds safe `data:image/` favicons from open tabs (`tabs.Tab.favIconUrl`) with zero
 *    extra network requests and skips `/_favicon/` lookups.
 * 3. Only if the user explicitly opts in (`remoteFaviconFallback: true`), falls back to DuckDuckGo's icon endpoint.
 * 4. Otherwise renders a crisp deterministic colored letter monogram.
 */

const PROBE_URL = "https://fme-uncached-probe.invalid";
const SAFE_DATA_IMAGE_URL_RE =
  /^(?:data:image\/[a-z0-9.+-]+;base64,|data:image\/svg\+xml[,;])/i;
const localCache = new Map<string, string | null>();
const inflightLookups = new Map<string, Promise<string | null>>();
let defaultGlobeSignaturePromise: Promise<string | null> | null = null;

export function getLocalFaviconEndpoint(pageUrl: string, size = 32): string {
  if (!supportsLocalFaviconEndpoint() || typeof chrome === "undefined" || !chrome.runtime?.getURL) {
    return "";
  }
  const url = new URL(chrome.runtime.getURL("/_favicon/"));
  url.searchParams.set("pageUrl", pageUrl);
  url.searchParams.set("size", String(size));
  return url.toString();
}

/**
 * Seeds the in-memory local favicon cache with a safe `data:image/` URL (for example from
 * Firefox's `tabs.Tab.favIconUrl`) without making any network requests.
 */
export function seedLocalFavicon(domain: string, favIconUrl: string | undefined): boolean {
  const key = domain.trim().toLowerCase();
  if (!key || !favIconUrl || !SAFE_DATA_IMAGE_URL_RE.test(favIconUrl)) {
    return false;
  }
  localCache.set(key, favIconUrl);
  return true;
}

export function getDuckDuckGoFaviconUrl(domain: string): string {
  return `https://icons.duckduckgo.com/ip3/${encodeURIComponent(domain)}.ico`;
}

function hashBytes(buffer: ArrayBuffer): string {
  const bytes = new Uint8Array(buffer);
  let hash = 2166136261;
  for (let i = 0; i < bytes.length; i += 1) {
    hash ^= bytes[i]!;
    hash = Math.imul(hash, 16777619);
  }
  return `${bytes.length}:${hash >>> 0}`;
}

async function fetchLocalSignature(pageUrl: string, size: number): Promise<{
  endpoint: string;
  signature: string;
} | null> {
  const endpoint = getLocalFaviconEndpoint(pageUrl, size);
  if (!endpoint) return null;

  try {
    const response = await fetch(endpoint);
    if (!response.ok) return null;
    const buffer = await response.arrayBuffer();
    if (buffer.byteLength === 0) return null;
    return { endpoint, signature: hashBytes(buffer) };
  } catch {
    return null;
  }
}

function getDefaultGlobeSignature(size: number): Promise<string | null> {
  if (!defaultGlobeSignaturePromise) {
    defaultGlobeSignaturePromise = fetchLocalSignature(PROBE_URL, size).then(
      (res) => res?.signature ?? null,
    );
  }
  return defaultGlobeSignaturePromise;
}

/**
 * Synchronously reads a previously checked local favicon result from memory.
 * Returns `undefined` when `domain` has not yet been checked, or `string | null` once resolved.
 */
export function getCachedLocalFavicon(domain: string): string | null | undefined {
  const key = domain.toLowerCase();
  if (!localCache.has(key)) {
    return undefined;
  }
  return localCache.get(key) ?? null;
}

/**
 * Checks whether the browser has a real (non-default-globe) cached favicon locally for `domain`.
 * Returns the local `/_favicon/` URL if found, or `null` if uncached.
 * Concurrent lookups for the same domain share a single in-flight request.
 */
export function lookupLocalCachedFavicon(
  domain: string,
  size = 32,
): Promise<string | null> {
  const key = domain.toLowerCase();
  if (localCache.has(key)) {
    return Promise.resolve(localCache.get(key) ?? null);
  }

  if (!supportsLocalFaviconEndpoint()) {
    return Promise.resolve(null);
  }

  const inflight = inflightLookups.get(key);
  if (inflight) {
    return inflight;
  }

  const lookupPromise = (async () => {
    try {
      const defaultSig = await getDefaultGlobeSignature(size);
      const candidates = [`https://${key}`, `https://www.${key}`];

      for (const candidate of candidates) {
        const result = await fetchLocalSignature(candidate, size);
        if (result && result.signature !== defaultSig) {
          localCache.set(key, result.endpoint);
          return result.endpoint;
        }
      }

      localCache.set(key, null);
      return null;
    } finally {
      inflightLookups.delete(key);
    }
  })();

  inflightLookups.set(key, lookupPromise);
  return lookupPromise;
}

export function __resetFaviconCacheForTesting(): void {
  localCache.clear();
  inflightLookups.clear();
  defaultGlobeSignaturePromise = null;
}

const MONOGRAM_COLORS = [
  { bg: "#dbeafe", fg: "#1d4ed8" },
  { bg: "#dcfce7", fg: "#15803d" },
  { bg: "#fef3c7", fg: "#b45309" },
  { bg: "#fce7f3", fg: "#be185d" },
  { bg: "#ede9fe", fg: "#6d28d9" },
  { bg: "#ffedd5", fg: "#c2410c" },
  { bg: "#cffafe", fg: "#0e7490" },
  { bg: "#e0e7ff", fg: "#4338ca" },
] as const;

export interface MonogramBadge {
  letter: string;
  tone: number;
  bg: string;
  fg: string;
}

export function getMonogramBadge(label: string): MonogramBadge {
  const clean = label.trim().replace(/^www\./i, "");
  const letterMatch = /[a-z0-9]/i.exec(clean);
  const letter = (letterMatch?.[0] ?? "@").toUpperCase();

  let hash = 0;
  for (let i = 0; i < clean.length; i += 1) {
    hash = (hash * 31 + clean.charCodeAt(i)) >>> 0;
  }
  const tone = hash % MONOGRAM_COLORS.length;
  const color = MONOGRAM_COLORS[tone]!;
  return {
    letter,
    tone,
    bg: color.bg,
    fg: color.fg,
  };
}
