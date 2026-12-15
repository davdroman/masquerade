import { describe, expect, it } from "vitest";
import {
  displayDomain,
  extractTabSiteInfo,
  matchesDomain,
  matchesSearchQuery,
  normalizeDomain,
  validateEmailPrefix,
} from "../domain";
import type { MaskedEmail } from "../types";

const sampleMask: MaskedEmail = {
  id: "mask-1",
  email: "clever.fox1234@fastmail.com",
  state: "enabled",
  forDomain: "https://www.github.com",
  description: "Work OSS account",
  url: null,
  createdBy: "Fastmail Masked Email",
  createdAt: "2026-12-01T10:00:00Z",
  lastMessageAt: null,
};

describe("normalizeDomain", () => {
  it("strips protocol, www, path, and port", () => {
    expect(normalizeDomain("https://www.Example.COM:8443/login?next=/")).toBe("example.com");
    expect(normalizeDomain("sub.example.com")).toBe("sub.example.com");
    expect(normalizeDomain("  www.fastmail.com  ")).toBe("fastmail.com");
  });

  it("ignores browser internal protocols", () => {
    expect(normalizeDomain("chrome://extensions")).toBe("");
    expect(normalizeDomain("about:blank")).toBe("");
    expect(normalizeDomain("chrome-extension://abc123/popup.html")).toBe("");
  });
});

describe("extractTabSiteInfo", () => {
  it("returns origin and normalized domain for http/https tabs", () => {
    expect(extractTabSiteInfo("https://www.github.com/settings/tokens")).toEqual({
      origin: "https://www.github.com",
      domain: "github.com",
    });
  });

  it("returns null for non-web tabs", () => {
    expect(extractTabSiteInfo("chrome://settings")).toBeNull();
    expect(extractTabSiteInfo(undefined)).toBeNull();
  });
});

describe("matchesDomain", () => {
  it("matches exact domains and subdomain relationships", () => {
    expect(matchesDomain("https://github.com", "www.github.com")).toBe(true);
    expect(matchesDomain("github.com", "gist.github.com")).toBe(true);
    expect(matchesDomain("https://login.github.com", "github.com")).toBe(true);
  });

  it("does not match unrelated domains or partial suffix collisions", () => {
    expect(matchesDomain("notgithub.com", "github.com")).toBe(false);
    expect(matchesDomain("example.com", "fastmail.com")).toBe(false);
    expect(matchesDomain("co.uk", "amazon.co.uk")).toBe(false);
    expect(matchesDomain("", "github.com")).toBe(false);
  });
});

describe("matchesSearchQuery", () => {
  it("supports multi-token matching across email, domain, description, state, and account label", () => {
    expect(matchesSearchQuery(sampleMask, "fox github")).toBe(true);
    expect(matchesSearchQuery(sampleMask, "oss personal", "Personal")).toBe(true);
    expect(matchesSearchQuery(sampleMask, "enabled")).toBe(true);
    expect(matchesSearchQuery(sampleMask, "fox gitlab")).toBe(false);
  });
});

describe("validateEmailPrefix", () => {
  it("accepts empty and valid Fastmail prefixes", () => {
    expect(validateEmailPrefix("")).toBeNull();
    expect(validateEmailPrefix("shopping_2026")).toBeNull();
  });

  it("rejects invalid characters or overly long prefixes", () => {
    expect(validateEmailPrefix("Bad-Prefix")).not.toBeNull();
    expect(validateEmailPrefix("has space")).not.toBeNull();
    expect(validateEmailPrefix("a".repeat(65))).not.toBeNull();
  });
});

describe("displayDomain", () => {
  it("shows clean normalized domain", () => {
    expect(displayDomain("https://www.stripe.com/dashboard")).toBe("stripe.com");
  });
});
