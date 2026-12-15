import { describe, expect, it } from "vitest";
import { validateEmailPrefix } from "../domain";
import {
  derivePrefixFromDescription,
  inferDomainFromText,
  resolveMaskDomain,
  suggestDescriptionForDomain,
} from "../serviceDomains";

describe("inferDomainFromText", () => {
  it("maps well-known service names to canonical domains", () => {
    expect(inferDomainFromText("Slack")).toBe("slack.com");
    expect(inferDomainFromText("Work GitHub account")).toBe("github.com");
    expect(inferDomainFromText("Disney+ family subscription")).toBe("disneyplus.com");
    expect(inferDomainFromText("1Password billing")).toBe("1password.com");
    expect(inferDomainFromText("American Express alerts")).toBe("americanexpress.com");
  });

  it("extracts explicit domains from descriptions without matching emails", () => {
    expect(inferDomainFromText("Account for linear.app")).toBe("linear.app");
    expect(inferDomainFromText("Used on https://www.myshop.co.uk/orders")).toBe("myshop.co.uk");
    expect(inferDomainFromText("Forwarded from user@example.org")).toBeNull();
  });

  it("matches short ambiguous names only on exact match", () => {
    expect(inferDomainFromText("X")).toBe("x.com");
    expect(inferDomainFromText("Max")).toBe("max.com");
    expect(inferDomainFromText("Maximum effort newsletter")).toBeNull();
  });

  it("returns null for unrecognized descriptions", () => {
    expect(inferDomainFromText("Local gym membership")).toBeNull();
    expect(inferDomainFromText("")).toBeNull();
  });
});

describe("resolveMaskDomain", () => {
  it("prefers explicit forDomain over inferred description", () => {
    expect(
      resolveMaskDomain({
        forDomain: "https://custom.example.com",
        description: "Slack",
      }),
    ).toEqual({
      domain: "custom.example.com",
      inferred: false,
    });
  });

  it("infers domain from description when forDomain is empty", () => {
    expect(
      resolveMaskDomain({
        forDomain: "",
        description: "Slack workspace",
      }),
    ).toEqual({
      domain: "slack.com",
      inferred: true,
    });
  });
});

describe("suggestDescriptionForDomain", () => {
  it("returns official display names for canonical domains and URLs", () => {
    expect(suggestDescriptionForDomain("x.com")).toBe("X");
    expect(suggestDescriptionForDomain("twitter.com")).toBe("X");
    expect(suggestDescriptionForDomain("slack.com")).toBe("Slack");
    expect(suggestDescriptionForDomain("github.com")).toBe("GitHub");
    expect(suggestDescriptionForDomain("gitlab.com")).toBe("GitLab");
    expect(suggestDescriptionForDomain("linkedin.com")).toBe("LinkedIn");
    expect(suggestDescriptionForDomain("youtube.com")).toBe("YouTube");
    expect(suggestDescriptionForDomain("https://1password.com/signin")).toBe("1Password");
    expect(suggestDescriptionForDomain("openai.com")).toBe("OpenAI");
    expect(suggestDescriptionForDomain("chatgpt.com")).toBe("ChatGPT");
    expect(suggestDescriptionForDomain("paypal.com")).toBe("PayPal");
    expect(suggestDescriptionForDomain("whatsapp.com")).toBe("WhatsApp");
    expect(suggestDescriptionForDomain("tiktok.com")).toBe("TikTok");
    expect(suggestDescriptionForDomain("wordpress.com")).toBe("WordPress");
    expect(suggestDescriptionForDomain("icloud.com")).toBe("iCloud");
    expect(suggestDescriptionForDomain("fastmail.com")).toBe("Fastmail");
    expect(suggestDescriptionForDomain("npmjs.com")).toBe("npm");
    expect(suggestDescriptionForDomain("pypi.org")).toBe("PyPI");
    expect(suggestDescriptionForDomain("disneyplus.com")).toBe("Disney+");
    expect(suggestDescriptionForDomain("easyjet.com")).toBe("easyJet");
  });

  it("walks from most-specific subdomain up to registrable domain", () => {
    expect(suggestDescriptionForDomain("app.slack.com")).toBe("Slack");
    expect(suggestDescriptionForDomain("gist.github.com")).toBe("GitHub");
    expect(suggestDescriptionForDomain("aws.amazon.com")).toBe("AWS");
    expect(suggestDescriptionForDomain("us-east-1.console.aws.amazon.com")).toBe("AWS");
    expect(suggestDescriptionForDomain("amazon.com")).toBe("Amazon");
    expect(suggestDescriptionForDomain("mail.google.com")).toBe("Gmail");
    expect(suggestDescriptionForDomain("docs.google.com")).toBe("Google Docs");
    expect(suggestDescriptionForDomain("drive.google.com")).toBe("Google Drive");
    expect(suggestDescriptionForDomain("cloud.google.com")).toBe("Google Cloud");
    expect(suggestDescriptionForDomain("antigravity.google.com")).toBe("Antigravity");
    expect(suggestDescriptionForDomain("accounts.google.com")).toBe("Google");
    expect(suggestDescriptionForDomain("tv.apple.com")).toBe("Apple TV");
    expect(suggestDescriptionForDomain("apple.com")).toBe("Apple");
  });

  it("derives clean display names from SERVICE_DOMAINS entries", () => {
    expect(suggestDescriptionForDomain("dropbox.com")).toBe("Dropbox");
    expect(suggestDescriptionForDomain("supabase.com")).toBe("Supabase");
    expect(suggestDescriptionForDomain("tailscale.com")).toBe("Tailscale");
    expect(suggestDescriptionForDomain("bsky.app")).toBe("Bluesky");
    expect(suggestDescriptionForDomain("thetrainline.com")).toBe("Trainline");
    expect(suggestDescriptionForDomain("datadoghq.com")).toBe("Datadog");
    expect(suggestDescriptionForDomain("postmarkapp.com")).toBe("Postmark");
    expect(suggestDescriptionForDomain("glovoapp.com")).toBe("Glovo");
  });

  it("handles country-code TLD variants of known brands", () => {
    expect(suggestDescriptionForDomain("amazon.co.uk")).toBe("Amazon");
    expect(suggestDescriptionForDomain("amazon.de")).toBe("Amazon");
    expect(suggestDescriptionForDomain("amazon.es")).toBe("Amazon");
    expect(suggestDescriptionForDomain("www.ebay.co.uk")).toBe("eBay");
    expect(suggestDescriptionForDomain("ebay.de")).toBe("eBay");
    expect(suggestDescriptionForDomain("google.co.uk")).toBe("Google");
    expect(suggestDescriptionForDomain("mail.google.co.uk")).toBe("Gmail");
    expect(suggestDescriptionForDomain("aws.amazon.co.uk")).toBe("AWS");
    expect(suggestDescriptionForDomain("1password.eu")).toBe("1Password");
  });

  it("falls back cleanly for unknown domains, subdomains, and multi-part public suffixes", () => {
    expect(suggestDescriptionForDomain("matte.app")).toBe("Matte");
    expect(suggestDescriptionForDomain("shop.acme-books.co.uk")).toBe("Acme Books");
    expect(suggestDescriptionForDomain("my.shop.acme-books.co.uk")).toBe("Acme Books");
    expect(suggestDescriptionForDomain("login.my-cool-tool.io")).toBe("My Cool Tool");
    expect(suggestDescriptionForDomain("dashboard.north_star.com.au")).toBe("North Star");
    expect(suggestDescriptionForDomain("hp.com")).toBe("HP");
    expect(suggestDescriptionForDomain("z.io")).toBe("Z");
    expect(suggestDescriptionForDomain("app.com")).toBe("App");
  });

  it("returns empty string for localhost, IPs, non-web schemes, and invalid hosts", () => {
    expect(suggestDescriptionForDomain("")).toBe("");
    expect(suggestDescriptionForDomain("   ")).toBe("");
    expect(suggestDescriptionForDomain("localhost")).toBe("");
    expect(suggestDescriptionForDomain("http://localhost:3000/login")).toBe("");
    expect(suggestDescriptionForDomain("app.localhost")).toBe("");
    expect(suggestDescriptionForDomain("127.0.0.1")).toBe("");
    expect(suggestDescriptionForDomain("http://192.168.1.1:8080/")).toBe("");
    expect(suggestDescriptionForDomain("[::1]")).toBe("");
    expect(suggestDescriptionForDomain("chrome://extensions")).toBe("");
    expect(suggestDescriptionForDomain("about:blank")).toBe("");
    expect(suggestDescriptionForDomain("file:///Users/test/index.html")).toBe("");
    expect(suggestDescriptionForDomain("co.uk")).toBe("");
  });
});

describe("derivePrefixFromDescription", () => {
  it("derives a single-word lowercase [a-z0-9] prefix from service descriptions", () => {
    expect(derivePrefixFromDescription("Slack")).toBe("slack");
    expect(derivePrefixFromDescription("Apple TV")).toBe("appletv");
    expect(derivePrefixFromDescription("Hacker News")).toBe("hackernews");
    expect(derivePrefixFromDescription("1Password")).toBe("1password");
    expect(derivePrefixFromDescription("Café & Co.")).toBe("cafeco");
    expect(derivePrefixFromDescription("Disney+")).toBe("disney");
    expect(derivePrefixFromDescription("my_cool-app.io")).toBe("mycoolappio");
  });

  it("returns empty string for blank or non-Latin punctuation-only input", () => {
    expect(derivePrefixFromDescription("")).toBe("");
    expect(derivePrefixFromDescription("   ")).toBe("");
    expect(derivePrefixFromDescription("!!! --- ___")).toBe("");
    expect(derivePrefixFromDescription("日本語")).toBe("");
  });

  it("truncates prefixes to 64 characters and always passes validateEmailPrefix", () => {
    const longInput = "Super Long Description Name ".repeat(5);
    const derived = derivePrefixFromDescription(longInput);
    expect(derived).toHaveLength(64);
    expect(derived).toMatch(/^[a-z0-9]+$/);
    expect(validateEmailPrefix(derived)).toBeNull();
  });
});
