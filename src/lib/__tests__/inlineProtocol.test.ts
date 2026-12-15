import { describe, expect, it } from "vitest";
import { buildInlineExistingMasks } from "../inlineProtocol";
import type { MaskedEmail } from "../types";

function makeMask(overrides: Partial<MaskedEmail> & Pick<MaskedEmail, "id" | "email">): MaskedEmail {
  return {
    state: "enabled",
    forDomain: "",
    description: "",
    url: null,
    createdBy: "Fastmail Masked Email Extension",
    createdAt: "2026-01-01T00:00:00Z",
    lastMessageAt: null,
    ...overrides,
  };
}

const ACCOUNTS = [
  { id: "acc-personal", label: "Personal" },
  { id: "acc-work", label: "Work" },
];

describe("buildInlineExistingMasks", () => {
  it("matches exact, subdomain, and inferred domains while excluding non-matching sites", () => {
    const masksByAccount: Record<string, MaskedEmail[]> = {
      "acc-personal": [
        makeMask({
          id: "gh-exact",
          email: "gh.exact@relay.example",
          forDomain: "https://github.com",
          description: "GitHub",
          createdAt: "2026-05-01T10:00:00Z",
        }),
        makeMask({
          id: "gh-inferred",
          email: "gh.desc@relay.example",
          forDomain: "",
          description: "GitHub CLI",
          createdAt: "2026-06-01T10:00:00Z",
        }),
        makeMask({
          id: "stripe-other",
          email: "stripe@relay.example",
          forDomain: "https://stripe.com",
          description: "Stripe",
          createdAt: "2026-07-01T10:00:00Z",
        }),
      ],
      "acc-work": [
        makeMask({
          id: "gh-sub",
          email: "gh.gist@acme.example",
          forDomain: "https://gist.github.com",
          description: "Gist",
          createdAt: "2026-06-15T10:00:00Z",
        }),
      ],
    };

    const result = buildInlineExistingMasks(ACCOUNTS, masksByAccount, "login.github.com");

    expect(result).toEqual([
      {
        id: "gh-inferred",
        email: "gh.desc@relay.example",
        description: "GitHub CLI",
        forDomain: "",
        accountId: "acc-personal",
        accountLabel: "Personal",
      },
      {
        id: "gh-exact",
        email: "gh.exact@relay.example",
        description: "GitHub",
        forDomain: "https://github.com",
        accountId: "acc-personal",
        accountLabel: "Personal",
      },
    ]);

    const onRootDomain = buildInlineExistingMasks(ACCOUNTS, masksByAccount, "github.com");
    expect(onRootDomain.map((m) => [m.id, m.accountLabel])).toEqual([
      ["gh-sub", "Work"],
      ["gh-inferred", "Personal"],
      ["gh-exact", "Personal"],
    ]);
  });

  it("keeps enabled and pending masks and filters out disabled and deleted masks", () => {
    const masksByAccount: Record<string, MaskedEmail[]> = {
      "acc-personal": [
        makeMask({
          id: "m-enabled",
          email: "enabled@relay.example",
          state: "enabled",
          forDomain: "https://linear.app",
          createdAt: "2026-03-01T00:00:00Z",
        }),
        makeMask({
          id: "m-pending",
          email: "pending@relay.example",
          state: "pending",
          forDomain: "https://linear.app",
          createdAt: "2026-04-01T00:00:00Z",
        }),
        makeMask({
          id: "m-disabled",
          email: "disabled@relay.example",
          state: "disabled",
          forDomain: "https://linear.app",
          createdAt: "2026-05-01T00:00:00Z",
        }),
        makeMask({
          id: "m-deleted",
          email: "deleted@relay.example",
          state: "deleted",
          forDomain: "https://linear.app",
          createdAt: "2026-06-01T00:00:00Z",
        }),
      ],
    };

    const result = buildInlineExistingMasks(ACCOUNTS, masksByAccount, "linear.app");
    expect(result.map((m) => m.id)).toEqual(["m-pending", "m-enabled"]);
  });

  it("sorts newest-first across multiple accounts and preserves account labels", () => {
    const masksByAccount: Record<string, MaskedEmail[]> = {
      "acc-personal": [
        makeMask({
          id: "oldest",
          email: "oldest@relay.example",
          forDomain: "https://acme.com",
          description: "Oldest",
          createdAt: "2025-01-01T00:00:00Z",
        }),
        makeMask({
          id: "newest",
          email: "newest@relay.example",
          forDomain: "https://acme.com",
          description: "Newest",
          createdAt: "2026-12-10T00:00:00Z",
        }),
      ],
      "acc-work": [
        makeMask({
          id: "middle",
          email: "middle@acme.example",
          forDomain: "https://app.acme.com",
          description: "Middle",
          createdAt: "2026-06-01T00:00:00Z",
        }),
      ],
    };

    const result = buildInlineExistingMasks(ACCOUNTS, masksByAccount, "acme.com");
    expect(result).toEqual([
      {
        id: "newest",
        email: "newest@relay.example",
        description: "Newest",
        forDomain: "https://acme.com",
        accountId: "acc-personal",
        accountLabel: "Personal",
      },
      {
        id: "middle",
        email: "middle@acme.example",
        description: "Middle",
        forDomain: "https://app.acme.com",
        accountId: "acc-work",
        accountLabel: "Work",
      },
      {
        id: "oldest",
        email: "oldest@relay.example",
        description: "Oldest",
        forDomain: "https://acme.com",
        accountId: "acc-personal",
        accountLabel: "Personal",
      },
    ]);
  });

  it("returns an empty array when siteDomain is blank or accounts are empty", () => {
    const masksByAccount: Record<string, MaskedEmail[]> = {
      "acc-personal": [
        makeMask({
          id: "m1",
          email: "m1@relay.example",
          forDomain: "https://example.com",
        }),
      ],
    };

    expect(buildInlineExistingMasks(ACCOUNTS, masksByAccount, "")).toEqual([]);
    expect(buildInlineExistingMasks(ACCOUNTS, masksByAccount, "   ")).toEqual([]);
    expect(buildInlineExistingMasks([], masksByAccount, "example.com")).toEqual([]);
  });
});
