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

/**
 * Infers a domain from a free-text description (e.g. "Slack workspace" -> "slack.com",
 * or "Account for linear.app" -> "linear.app").
 */
export function inferDomainFromText(text: string): string | null {
  const trimmed = text.trim();
  if (!trimmed) return null;

  // 1. Explicit domain or URL mentioned inside the description (avoid matching email addresses).
  const withoutEmails = trimmed.replace(/\S+@\S+\.\S+/g, " ");
  const domainMatch = EXPLICIT_DOMAIN_REGEX.exec(withoutEmails);
  if (domainMatch?.[1]) {
    const normalized = normalizeDomain(domainMatch[1]);
    if (normalized) return normalized;
  }

  // 2. Exact match for short/ambiguous brand names like "X" or "Max".
  const lower = trimmed.toLowerCase();
  if (EXACT_ONLY_SERVICE_DOMAINS[lower]) {
    return EXACT_ONLY_SERVICE_DOMAINS[lower]!;
  }

  // 3. Curated service name match on word boundaries.
  for (const entry of COMPILED_PATTERNS) {
    if (entry.regex.test(lower)) {
      return entry.domain;
    }
  }

  return null;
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
