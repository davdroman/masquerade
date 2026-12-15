import { describe, expect, it, vi } from "vitest";
import {
  FASTMAIL_SESSION_URL,
  FastmailApiError,
  MASKED_EMAIL_CAPABILITY,
  assertValidFastmailUrl,
  createMaskedEmail,
  destroyMaskedEmail,
  fetchFastmailSession,
  listMaskedEmails,
  updateMaskedEmail,
} from "../fastmail";

const mockAccount = {
  apiToken: "fmu1-secret-token",
  apiUrl: "https://api.fastmail.com/jmap/api/",
  jmapAccountId: "u123456",
};

function jsonResponse(body: unknown, status = 200): Response {
  return new Response(JSON.stringify(body), {
    status,
    headers: { "Content-Type": "application/json" },
  });
}

describe("assertValidFastmailUrl", () => {
  it("allows HTTPS Fastmail subdomains", () => {
    expect(assertValidFastmailUrl("https://api.fastmail.com/jmap/api/")).toBe(
      "https://api.fastmail.com/jmap/api/",
    );
    expect(assertValidFastmailUrl("https://jmap.fastmail.com/jmap/api/")).toBe(
      "https://jmap.fastmail.com/jmap/api/",
    );
  });

  it("rejects non-HTTPS or non-Fastmail hosts", () => {
    expect(() => assertValidFastmailUrl("http://api.fastmail.com/jmap/api/")).toThrow(
      FastmailApiError,
    );
    expect(() => assertValidFastmailUrl("https://evil.example.com/jmap/api/")).toThrow(
      FastmailApiError,
    );
    expect(() => assertValidFastmailUrl("https://notfastmail.com/jmap/api/")).toThrow(
      FastmailApiError,
    );
  });
});

describe("fetchFastmailSession", () => {
  it("extracts username, apiUrl, and masked email account ID", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        username: "alice@fastmail.com",
        apiUrl: "https://jmap.fastmail.com/jmap/api/",
        primaryAccounts: {
          [MASKED_EMAIL_CAPABILITY]: "u987",
        },
        accounts: {
          u987: { name: "alice@fastmail.com" },
        },
      }),
    );

    const session = await fetchFastmailSession("fmu1-abc", mockFetch);
    expect(mockFetch).toHaveBeenCalledWith(
      FASTMAIL_SESSION_URL,
      expect.objectContaining({
        method: "GET",
        headers: expect.objectContaining({
          Authorization: "Bearer fmu1-abc",
        }),
      }),
    );
    expect(session).toEqual({
      username: "alice@fastmail.com",
      apiUrl: "https://jmap.fastmail.com/jmap/api/",
      jmapAccountId: "u987",
      accountName: "alice@fastmail.com",
    });
  });

  it("throws descriptive error when Masked Email scope is missing", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        username: "alice@fastmail.com",
        apiUrl: "https://api.fastmail.com/jmap/api/",
        primaryAccounts: {},
      }),
    );

    await expect(fetchFastmailSession("fmu1-abc", mockFetch)).rejects.toThrow(/Masked Email/i);
  });

  it("throws auth error on 401", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(new Response("", { status: 401 }));
    await expect(fetchFastmailSession("fmu1-bad", mockFetch)).rejects.toThrow(/Invalid or expired/i);
  });
});

describe("listMaskedEmails", () => {
  it("lists and sorts masked emails newest-first", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        methodResponses: [
          [
            "MaskedEmail/get",
            {
              list: [
                {
                  id: "older",
                  email: "old@fastmail.com",
                  state: "enabled",
                  forDomain: "https://old.com",
                  description: "",
                  createdAt: "2026-01-01T00:00:00Z",
                  lastMessageAt: null,
                },
                {
                  id: "newer",
                  email: "new@fastmail.com",
                  state: "disabled",
                  forDomain: "https://new.com",
                  description: "Shop",
                  createdAt: "2026-06-01T00:00:00Z",
                  lastMessageAt: "2026-06-02T00:00:00Z",
                },
              ],
            },
            "list",
          ],
        ],
      }),
    );

    const list = await listMaskedEmails(mockAccount, mockFetch);
    expect(list.map((m) => m.id)).toEqual(["newer", "older"]);
    expect(list[0]?.description).toBe("Shop");
  });
});

describe("createMaskedEmail", () => {
  it("sends MaskedEmail/set create with optional prefix and returns created mask", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        methodResponses: [
          [
            "MaskedEmail/set",
            {
              created: {
                "new-masked-email": {
                  id: "me-42",
                  email: "shop.1234@fastmail.com",
                  createdAt: "2026-12-14T12:00:00Z",
                  createdBy: "Fastmail Masked Email",
                },
              },
            },
            "create",
          ],
        ],
      }),
    );

    const created = await createMaskedEmail(
      mockAccount,
      { forDomain: "https://shop.com", description: "Orders", emailPrefix: "shop" },
      mockFetch,
    );

    expect(created.id).toBe("me-42");
    expect(created.email).toBe("shop.1234@fastmail.com");
    expect(created.forDomain).toBe("https://shop.com");
    expect(created.description).toBe("Orders");
    expect(created.state).toBe("enabled");
  });

  it("rejects invalid prefix before hitting the network", async () => {
    const mockFetch = vi.fn<typeof fetch>();
    await expect(
      createMaskedEmail(mockAccount, { emailPrefix: "INVALID!" }, mockFetch),
    ).rejects.toThrow(FastmailApiError);
    expect(mockFetch).not.toHaveBeenCalled();
  });
});

describe("updateMaskedEmail & destroyMaskedEmail", () => {
  it("updates masked email state", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        methodResponses: [["MaskedEmail/set", { updated: { "me-1": null } }, "update"]],
      }),
    );

    await expect(
      updateMaskedEmail(mockAccount, "me-1", { state: "disabled", description: "Spam" }, mockFetch),
    ).resolves.toBeUndefined();
  });

  it("surfaces notDestroyed failures", async () => {
    const mockFetch = vi.fn<typeof fetch>().mockResolvedValue(
      jsonResponse({
        methodResponses: [
          [
            "MaskedEmail/set",
            {
              notDestroyed: {
                "me-1": { type: "forbidden", description: "Address has received messages" },
              },
            },
            "destroy",
          ],
        ],
      }),
    );

    await expect(destroyMaskedEmail(mockAccount, "me-1", mockFetch)).rejects.toThrow(
      /received messages/i,
    );
  });
});
