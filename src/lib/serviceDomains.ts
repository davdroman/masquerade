import { normalizeDomain } from "./domain";
import type { MaskedEmail } from "./types";

/**
 * Curated local mapping from common service names to their canonical domains.
 * Used only when a masked email has no `forDomain` set, so masks created with
 * just a description (e.g. "Slack", "GitHub") still get site icons and
 * current-tab matching — 100% locally with zero network lookups.
 */
export const SERVICE_DOMAINS: ReadonlyArray<readonly [string, string]> = [
  // Multi-word / specific names first (matched before shorter tokens)
  ["american airlines", "aa.com"],
  ["american express", "americanexpress.com"],
  ["app store", "apple.com"],
  ["apple tv", "tv.apple.com"],
  ["bank of america", "bankofamerica.com"],
  ["best buy", "bestbuy.com"],
  ["british airways", "britishairways.com"],
  ["disney plus", "disneyplus.com"],
  ["disney+", "disneyplus.com"],
  ["fly.io", "fly.io"],
  ["google cloud", "cloud.google.com"],
  ["hacker news", "news.ycombinator.com"],
  ["hbo max", "max.com"],
  ["home assistant", "home-assistant.io"],
  ["hugging face", "huggingface.co"],
  ["just eat", "just-eat.co.uk"],
  ["lemon squeezy", "lemonsqueezy.com"],
  ["new york times", "nytimes.com"],
  ["prime video", "primevideo.com"],
  ["stack overflow", "stackoverflow.com"],
  ["the verge", "theverge.com"],
  ["uber eats", "ubereats.com"],
  ["wells fargo", "wellsfargo.com"],

  // Communication & productivity
  ["slack", "slack.com"],
  ["discord", "discord.com"],
  ["notion", "notion.so"],
  ["linear", "linear.app"],
  ["figma", "figma.com"],
  ["zoom", "zoom.us"],
  ["dropbox", "dropbox.com"],
  ["trello", "trello.com"],
  ["jira", "atlassian.com"],
  ["confluence", "atlassian.com"],
  ["atlassian", "atlassian.com"],
  ["asana", "asana.com"],
  ["monday", "monday.com"],
  ["airtable", "airtable.com"],
  ["miro", "miro.com"],
  ["canva", "canva.com"],
  ["adobe", "adobe.com"],
  ["calendly", "calendly.com"],
  ["loom", "loom.com"],
  ["obsidian", "obsidian.md"],
  ["todoist", "todoist.com"],
  ["evernote", "evernote.com"],
  ["raycast", "raycast.com"],
  ["fastmail", "fastmail.com"],
  ["proton", "proton.me"],
  ["whatsapp", "whatsapp.com"],
  ["telegram", "telegram.org"],
  ["signal", "signal.org"],

  // Developer, cloud & AI
  ["github", "github.com"],
  ["gitlab", "gitlab.com"],
  ["bitbucket", "bitbucket.org"],
  ["openai", "openai.com"],
  ["chatgpt", "chatgpt.com"],
  ["claude", "claude.ai"],
  ["anthropic", "anthropic.com"],
  ["perplexity", "perplexity.ai"],
  ["cursor", "cursor.com"],
  ["vercel", "vercel.com"],
  ["netlify", "netlify.com"],
  ["cloudflare", "cloudflare.com"],
  ["supabase", "supabase.com"],
  ["tailscale", "tailscale.com"],
  ["hetzner", "hetzner.com"],
  ["digitalocean", "digitalocean.com"],
  ["linode", "linode.com"],
  ["heroku", "heroku.com"],
  ["render", "render.com"],
  ["railway", "railway.com"],
  ["aws", "aws.amazon.com"],
  ["azure", "azure.microsoft.com"],
  ["docker", "docker.com"],
  ["npmjs", "npmjs.com"],
  ["npm", "npmjs.com"],
  ["pypi", "pypi.org"],
  ["sentry", "sentry.io"],
  ["datadog", "datadoghq.com"],
  ["posthog", "posthog.com"],
  ["resend", "resend.com"],
  ["postmark", "postmarkapp.com"],
  ["mailgun", "mailgun.com"],
  ["twilio", "twilio.com"],
  ["clerk", "clerk.com"],
  ["auth0", "auth0.com"],
  ["okta", "okta.com"],
  ["expo", "expo.dev"],
  ["revenuecat", "revenuecat.com"],
  ["jetbrains", "jetbrains.com"],
  ["zed", "zed.dev"],
  ["stackoverflow", "stackoverflow.com"],
  ["namecheap", "namecheap.com"],
  ["porkbun", "porkbun.com"],
  ["godaddy", "godaddy.com"],
  ["hover", "hover.com"],
  ["1password", "1password.com"],
  ["bitwarden", "bitwarden.com"],
  ["unraid", "unraid.net"],
  ["synology", "synology.com"],
  ["ubiquiti", "ui.com"],
  ["unifi", "ui.com"],
  ["jellyfin", "jellyfin.org"],
  ["plex", "plex.tv"],

  // Social & media
  ["reddit", "reddit.com"],
  ["twitter", "x.com"],
  ["bluesky", "bsky.app"],
  ["mastodon", "mastodon.social"],
  ["youtube", "youtube.com"],
  ["twitch", "twitch.tv"],
  ["linkedin", "linkedin.com"],
  ["instagram", "instagram.com"],
  ["facebook", "facebook.com"],
  ["pinterest", "pinterest.com"],
  ["tiktok", "tiktok.com"],
  ["snapchat", "snapchat.com"],
  ["substack", "substack.com"],
  ["medium", "medium.com"],
  ["goodreads", "goodreads.com"],
  ["strava", "strava.com"],
  ["duolingo", "duolingo.com"],
  ["netflix", "netflix.com"],
  ["spotify", "spotify.com"],
  ["hulu", "hulu.com"],
  ["crunchyroll", "crunchyroll.com"],
  ["audible", "audible.com"],
  ["nytimes", "nytimes.com"],
  ["wsj", "wsj.com"],
  ["patreon", "patreon.com"],
  ["kickstarter", "kickstarter.com"],
  ["gumroad", "gumroad.com"],
  ["lemonsqueezy", "lemonsqueezy.com"],
  ["paddle", "paddle.com"],
  ["steam", "steampowered.com"],
  ["nintendo", "nintendo.com"],
  ["playstation", "playstation.com"],
  ["xbox", "xbox.com"],

  // Finance, shopping & travel
  ["stripe", "stripe.com"],
  ["paypal", "paypal.com"],
  ["venmo", "venmo.com"],
  ["wise", "wise.com"],
  ["revolut", "revolut.com"],
  ["monzo", "monzo.com"],
  ["n26", "n26.com"],
  ["amex", "americanexpress.com"],
  ["chase", "chase.com"],
  ["coinbase", "coinbase.com"],
  ["kraken", "kraken.com"],
  ["robinhood", "robinhood.com"],
  ["amazon", "amazon.com"],
  ["kindle", "amazon.com"],
  ["apple", "apple.com"],
  ["icloud", "icloud.com"],
  ["google", "google.com"],
  ["microsoft", "microsoft.com"],
  ["shopify", "shopify.com"],
  ["ebay", "ebay.com"],
  ["etsy", "etsy.com"],
  ["ikea", "ikea.com"],
  ["target", "target.com"],
  ["walmart", "walmart.com"],
  ["costco", "costco.com"],
  ["nike", "nike.com"],
  ["zara", "zara.com"],
  ["uniqlo", "uniqlo.com"],
  ["vinted", "vinted.com"],
  ["wallapop", "wallapop.com"],
  ["mercadona", "mercadona.es"],
  ["airbnb", "airbnb.com"],
  ["booking", "booking.com"],
  ["expedia", "expedia.com"],
  ["uber", "uber.com"],
  ["lyft", "lyft.com"],
  ["cabify", "cabify.com"],
  ["bolt", "bolt.eu"],
  ["doordash", "doordash.com"],
  ["deliveroo", "deliveroo.co.uk"],
  ["glovo", "glovoapp.com"],
  ["delta", "delta.com"],
  ["united", "united.com"],
  ["ryanair", "ryanair.com"],
  ["easyjet", "easyjet.com"],
  ["iberia", "iberia.com"],
  ["vueling", "vueling.com"],
  ["lufthansa", "lufthansa.com"],
  ["trainline", "thetrainline.com"],
  ["renfe", "renfe.com"],
  ["setapp", "setapp.com"],
];

// Single-word names that are too ambiguous for substring matching, only matched if the whole description equals them.
const EXACT_ONLY_SERVICE_DOMAINS: Readonly<Record<string, string>> = {
  x: "x.com",
  max: "max.com",
  box: "box.com",
  arc: "arc.net",
  dia: "diabrowser.com",
};

const EXPLICIT_DOMAIN_REGEX =
  /(?:https?:\/\/)?(?:www\.)?([a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?(?:\.[a-z0-9](?:[a-z0-9-]{0,61}[a-z0-9])?)*\.[a-z]{2,12})(?:\/|$|[\s),;:])/i;

function escapeRegex(value: string): string {
  return value.replace(/[.*+?^${}()|[\]\\]/g, "\\$&");
}

const COMPILED_PATTERNS = SERVICE_DOMAINS.map(([name, domain]) => ({
  name,
  domain,
  // Word boundary that works nicely for names ending in "+" (e.g. "disney+") or starting with digits ("1password").
  regex: new RegExp(`(?:^|[^a-z0-9])${escapeRegex(name)}(?:$|[^a-z0-9])`, "i"),
}));

export interface ResolvedDomain {
  domain: string;
  inferred: boolean;
}

const INFER_DOMAIN_CACHE_MAX_SIZE = 2000;
const inferDomainCache = new Map<string, string | null>();

/**
 * Infers a domain from a free-text description (e.g. "Slack workspace" -> "slack.com",
 * or "Account for linear.app" -> "linear.app").
 */
export function inferDomainFromText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  if (inferDomainCache.has(trimmed)) {
    return inferDomainCache.get(trimmed) ?? null;
  }

  let result: string | null = null;

  // 1. Explicit domain or URL mentioned inside the description (avoid matching email addresses).
  const withoutEmails = trimmed.replace(/\S+@\S+\.\S+/g, " ");
  const domainMatch = EXPLICIT_DOMAIN_REGEX.exec(withoutEmails);
  if (domainMatch?.[1]) {
    const normalized = normalizeDomain(domainMatch[1]);
    if (normalized) {
      result = normalized;
    }
  }

  if (result === null) {
    // 2. Exact match for short/ambiguous brand names like "X" or "Max".
    const lower = trimmed.toLowerCase();
    if (Object.prototype.hasOwnProperty.call(EXACT_ONLY_SERVICE_DOMAINS, lower)) {
      result = EXACT_ONLY_SERVICE_DOMAINS[lower]!;
    } else {
      // 3. Curated service name match on word boundaries.
      for (const entry of COMPILED_PATTERNS) {
        if (entry.regex.test(lower)) {
          result = entry.domain;
          break;
        }
      }
    }
  }

  if (inferDomainCache.size >= INFER_DOMAIN_CACHE_MAX_SIZE) {
    const oldestKey = inferDomainCache.keys().next().value;
    if (oldestKey !== undefined) {
      inferDomainCache.delete(oldestKey);
    }
  }
  inferDomainCache.set(trimmed, result);

  return result;
}

/**
 * Resolves the canonical domain for a masked email:
 * uses `forDomain` when set, otherwise falls back to inferring from `description`.
 */
export function resolveMaskDomain(
  mask: Pick<MaskedEmail, "forDomain" | "description">,
): ResolvedDomain | null {
  const explicit = normalizeDomain(mask.forDomain);
  if (explicit) {
    return { domain: explicit, inferred: false };
  }

  const inferred = inferDomainFromText(mask.description);
  if (inferred) {
    return { domain: inferred, inferred: true };
  }

  return null;
}

/**
 * Canonical domain -> official display name overrides.
 * Covers major services, brand-specific casing, multi-word names, and product subdomains.
 */
export const DOMAIN_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  // Multi-word & official brand names
  "aa.com": "American Airlines",
  "americanexpress.com": "American Express",
  "apple.com": "Apple",
  "tv.apple.com": "Apple TV",
  "music.apple.com": "Apple Music",
  "icloud.com": "iCloud",
  "bankofamerica.com": "Bank of America",
  "bestbuy.com": "Best Buy",
  "britishairways.com": "British Airways",
  "disneyplus.com": "Disney+",
  "fly.io": "Fly.io",
  "news.ycombinator.com": "Hacker News",
  "max.com": "Max",
  "home-assistant.io": "Home Assistant",
  "huggingface.co": "Hugging Face",
  "just-eat.co.uk": "Just Eat",
  "just-eat.com": "Just Eat",
  "lemonsqueezy.com": "Lemon Squeezy",
  "nytimes.com": "New York Times",
  "primevideo.com": "Prime Video",
  "stackoverflow.com": "Stack Overflow",
  "theverge.com": "The Verge",
  "ubereats.com": "Uber Eats",
  "wellsfargo.com": "Wells Fargo",

  // Google ecosystem
  "google.com": "Google",
  "mail.google.com": "Gmail",
  "docs.google.com": "Google Docs",
  "drive.google.com": "Google Drive",
  "cloud.google.com": "Google Cloud",
  "calendar.google.com": "Google Calendar",
  "photos.google.com": "Google Photos",
  "maps.google.com": "Google Maps",
  "play.google.com": "Google Play",
  "meet.google.com": "Google Meet",
  "antigravity.google.com": "Antigravity",

  // Communication & productivity
  "slack.com": "Slack",
  "discord.com": "Discord",
  "notion.so": "Notion",
  "notion.site": "Notion",
  "linear.app": "Linear",
  "figma.com": "Figma",
  "atlassian.com": "Atlassian",
  "raycast.com": "Raycast",
  "fastmail.com": "Fastmail",
  "fastmail.fm": "Fastmail",
  "proton.me": "Proton",
  "protonmail.com": "Proton",
  "whatsapp.com": "WhatsApp",
  "telegram.org": "Telegram",
  "t.me": "Telegram",
  "wordpress.com": "WordPress",
  "wordpress.org": "WordPress",

  // Developer, cloud & AI
  "github.com": "GitHub",
  "github.io": "GitHub",
  "gitlab.com": "GitLab",
  "openai.com": "OpenAI",
  "chatgpt.com": "ChatGPT",
  "claude.ai": "Claude",
  "anthropic.com": "Anthropic",
  "vercel.com": "Vercel",
  "cloudflare.com": "Cloudflare",
  "digitalocean.com": "DigitalOcean",
  "railway.com": "Railway",
  "railway.app": "Railway",
  "aws.amazon.com": "AWS",
  "azure.microsoft.com": "Azure",
  "npmjs.com": "npm",
  "pypi.org": "PyPI",
  "posthog.com": "PostHog",
  "revenuecat.com": "RevenueCat",
  "jetbrains.com": "JetBrains",
  "godaddy.com": "GoDaddy",
  "1password.com": "1Password",
  "ui.com": "Ubiquiti",

  // Social & media
  "x.com": "X",
  "twitter.com": "X",
  "reddit.com": "Reddit",
  "youtube.com": "YouTube",
  "linkedin.com": "LinkedIn",
  "tiktok.com": "TikTok",
  "netflix.com": "Netflix",
  "spotify.com": "Spotify",
  "wsj.com": "WSJ",
  "steampowered.com": "Steam",
  "steamcommunity.com": "Steam",
  "playstation.com": "PlayStation",

  // Finance, shopping & travel
  "stripe.com": "Stripe",
  "paypal.com": "PayPal",
  "n26.com": "N26",
  "amazon.com": "Amazon",
  "ebay.com": "eBay",
  "ikea.com": "IKEA",
  "airbnb.com": "Airbnb",
  "booking.com": "Booking.com",
  "uber.com": "Uber",
  "doordash.com": "DoorDash",
  "deliveroo.co.uk": "Deliveroo",
  "deliveroo.com": "Deliveroo",
  "easyjet.com": "easyJet",
  "mercadona.es": "Mercadona",
  "mercadona.com": "Mercadona",
};

const CCTLD_BRAND_DISPLAY_NAMES: Readonly<Record<string, string>> = {
  "1password": "1Password",
  adobe: "Adobe",
  airbnb: "Airbnb",
  amazon: "Amazon",
  apple: "Apple",
  audible: "Audible",
  booking: "Booking.com",
  costco: "Costco",
  deliveroo: "Deliveroo",
  disneyplus: "Disney+",
  duolingo: "Duolingo",
  easyjet: "easyJet",
  ebay: "eBay",
  etsy: "Etsy",
  expedia: "Expedia",
  fastmail: "Fastmail",
  google: "Google",
  hetzner: "Hetzner",
  ikea: "IKEA",
  "just-eat": "Just Eat",
  lufthansa: "Lufthansa",
  mercadona: "Mercadona",
  microsoft: "Microsoft",
  netflix: "Netflix",
  nike: "Nike",
  nintendo: "Nintendo",
  paypal: "PayPal",
  playstation: "PlayStation",
  ryanair: "Ryanair",
  shopify: "Shopify",
  spotify: "Spotify",
  strava: "Strava",
  tiktok: "TikTok",
  uber: "Uber",
  uniqlo: "Uniqlo",
  vinted: "Vinted",
  walmart: "Walmart",
  whatsapp: "WhatsApp",
  wordpress: "WordPress",
  yahoo: "Yahoo",
  youtube: "YouTube",
  zara: "Zara",
};

const GENERIC_SUBDOMAINS = new Set([
  "www",
  "m",
  "mobile",
  "web",
  "app",
  "my",
  "account",
  "accounts",
  "login",
  "signin",
  "signup",
  "auth",
  "sso",
  "id",
  "portal",
  "dashboard",
  "console",
  "billing",
  "checkout",
  "shop",
  "store",
  "mail",
  "beta",
  "staging",
  "dev",
  "docs",
  "support",
  "help",
  "status",
]);

const MULTI_PART_PUBLIC_SUFFIXES = new Set([
  "co.uk",
  "org.uk",
  "gov.uk",
  "ac.uk",
  "com.au",
  "net.au",
  "org.au",
  "co.jp",
  "ne.jp",
  "or.jp",
  "com.br",
  "com.mx",
  "co.nz",
  "co.za",
  "co.in",
  "com.sg",
  "com.hk",
  "com.tw",
  "co.kr",
  "com.es",
  "com.ar",
  "co.id",
  "com.tr",
  "com.pl",
  "com.ua",
  "co.il",
]);

// Two-letter TLDs commonly used as generic/tech TLDs rather than regional variants.
const GENERIC_TWO_LETTER_TLDS = new Set([
  "ai",
  "cc",
  "co",
  "fm",
  "gg",
  "io",
  "is",
  "ly",
  "me",
  "sh",
  "so",
  "to",
  "tv",
  "ws",
]);

const VALID_TLD_REGEX = /^(?:[a-z]{2,}|xn--[a-z0-9-]+)$/;
const VALID_HOST_LABEL_REGEX = /^[a-z0-9](?:[a-z0-9-_]*[a-z0-9])?$/;

function titleCaseWord(word: string): string {
  if (!word) return "";
  return word[0]!.toUpperCase() + word.slice(1).toLowerCase();
}

function titleCasePhrase(phrase: string): string {
  return phrase
    .split(/\s+/)
    .filter(Boolean)
    .map(titleCaseWord)
    .join(" ");
}

function formatUnknownDomainLabel(label: string): string {
  const words = label
    .split(/[-_]+/)
    .map((part) => part.trim())
    .filter(Boolean);
  if (words.length === 0) return "";
  if (words.length === 1 && words[0]!.length <= 2) {
    return words[0]!.toUpperCase();
  }
  return words.map(titleCaseWord).join(" ");
}

function isCountryPublicSuffix(suffix: string): boolean {
  if (MULTI_PART_PUBLIC_SUFFIXES.has(suffix)) {
    return true;
  }
  return suffix.length === 2 && /^[a-z]{2}$/.test(suffix) && !GENERIC_TWO_LETTER_TLDS.has(suffix);
}

const RESOLVED_DOMAIN_DISPLAY_NAMES: Readonly<Record<string, string>> = (() => {
  const shortestServiceKeyByDomain = new Map<string, string>();

  const registerCandidate = (name: string, domain: string) => {
    const existing = shortestServiceKeyByDomain.get(domain);
    if (!existing || name.length < existing.length) {
      shortestServiceKeyByDomain.set(domain, name);
    }
  };

  for (const [name, domain] of SERVICE_DOMAINS) {
    registerCandidate(name, domain);
  }
  for (const [name, domain] of Object.entries(EXACT_ONLY_SERVICE_DOMAINS)) {
    registerCandidate(name, domain);
  }

  const combined: Record<string, string> = {};
  for (const [domain, serviceKey] of shortestServiceKeyByDomain) {
    combined[domain] = titleCasePhrase(serviceKey);
  }
  for (const [domain, displayName] of Object.entries(DOMAIN_DISPLAY_NAMES)) {
    combined[domain] = displayName;
  }

  return combined;
})();

/**
 * Suggests a clean human-readable service description for a domain or URL
 * (e.g. `x.com` -> "X", `github.com` -> "GitHub", `shop.acme-books.co.uk` -> "Acme Books").
 * Returns `""` for non-web URLs, `localhost`, bare IP addresses, or invalid hostnames.
 */
export function suggestDescriptionForDomain(domainOrUrl: string): string {
  const hostname = normalizeDomain(domainOrUrl).replace(/\.+$/, "");
  if (!hostname) return "";
  if (hostname === "localhost" || hostname.endsWith(".localhost")) return "";
  if (hostname.includes(":") || /^[\d.]+$/.test(hostname)) return "";

  const labels = hostname.split(".");
  if (labels.length < 2) return "";
  if (!labels.every((label) => VALID_HOST_LABEL_REGEX.test(label))) return "";
  if (!VALID_TLD_REGEX.test(labels[labels.length - 1]!)) return "";

  // 1. Walk from most-specific hostname up to registrable domain for canonical matches.
  for (let i = 0; i <= labels.length - 2; i += 1) {
    const candidate = labels.slice(i).join(".");
    const match = RESOLVED_DOMAIN_DISPLAY_NAMES[candidate];
    if (match) {
      return match;
    }
  }

  // 2. Separate public suffix (handling common multi-part ccTLD suffixes).
  const lastTwo = `${labels[labels.length - 2]!}.${labels[labels.length - 1]!}`;
  let suffix: string;
  let prefixLabels: string[];

  if (MULTI_PART_PUBLIC_SUFFIXES.has(lastTwo)) {
    if (labels.length < 3) return "";
    suffix = lastTwo;
    prefixLabels = labels.slice(0, -2);
  } else {
    suffix = labels[labels.length - 1]!;
    prefixLabels = labels.slice(0, -1);
  }

  if (prefixLabels.length === 0) return "";

  // 3. Handle country-code TLD variants of known global brands (e.g. amazon.co.uk, ebay.co.uk).
  if (isCountryPublicSuffix(suffix)) {
    const sld = prefixLabels[prefixLabels.length - 1]!;
    if (prefixLabels.length > 1) {
      for (let i = 0; i < prefixLabels.length - 1; i += 1) {
        const comCandidate = `${prefixLabels.slice(i).join(".")}.com`;
        const subMatch = RESOLVED_DOMAIN_DISPLAY_NAMES[comCandidate];
        if (subMatch) {
          return subMatch;
        }
      }
    }
    const brandMatch = CCTLD_BRAND_DISPLAY_NAMES[sld];
    if (brandMatch) {
      return brandMatch;
    }
  }

  // 4. Fallback: strip common generic leading subdomains and title-case the main domain label.
  const remaining = [...prefixLabels];
  while (remaining.length > 1 && GENERIC_SUBDOMAINS.has(remaining[0]!)) {
    remaining.shift();
  }

  const mainLabel = remaining[remaining.length - 1]!;
  return formatUnknownDomainLabel(mainLabel);
}

const MAX_EMAIL_PREFIX_LENGTH = 64;

/**
 * Derives a Fastmail-compatible one-word email prefix from a free-text description:
 * normalizes Unicode (NFKD), strips diacritics, lowercases, removes all non-`[a-z0-9]`
 * characters, and truncates cleanly to 64 characters.
 */
export function derivePrefixFromDescription(description: string): string {
  return description
    .normalize("NFKD")
    .replace(/[\u0300-\u036f]/g, "")
    .toLowerCase()
    .replace(/[^a-z0-9]/g, "")
    .slice(0, MAX_EMAIL_PREFIX_LENGTH);
}
