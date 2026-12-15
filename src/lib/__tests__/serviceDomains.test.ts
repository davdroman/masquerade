import { describe, expect, it } from "vitest";
import { inferDomainFromText, resolveMaskDomain } from "../serviceDomains";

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
