import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  __resetFaviconCacheForTesting,
  getCachedLocalFavicon,
  getLocalFaviconEndpoint,
  lookupLocalCachedFavicon,
  seedLocalFavicon,
} from "../favicon";

function makeBinaryResponse(bytes: number[]): Response {
  const buffer = new Uint8Array(bytes).buffer;
  return {
    ok: true,
    arrayBuffer: async () => buffer,
  } as unknown as Response;
}

describe("favicon local cache & deduplication", () => {
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;

  beforeEach(() => {
    __resetFaviconCacheForTesting();
    Object.defineProperty(globalThis, "chrome", {
      value: {
        runtime: {
          getURL: (path: string) => `chrome-extension://test-id${path}`,
        },
      },
      configurable: true,
    });
  });

  afterEach(() => {
    __resetFaviconCacheForTesting();
    vi.unstubAllGlobals();
    Object.defineProperty(globalThis, "chrome", {
      value: originalChrome,
      configurable: true,
    });
    globalThis.fetch = originalFetch;
    vi.restoreAllMocks();
  });

  it("returns undefined before lookup and caches found favicon URLs synchronously", async () => {
    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("fme-uncached-probe.invalid")) {
        return makeBinaryResponse([1, 2, 3, 4]);
      }
      return makeBinaryResponse([9, 8, 7, 6]);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(getCachedLocalFavicon("github.com")).toBeUndefined();

    const resolved = await lookupLocalCachedFavicon("GitHub.com", 32);
    expect(resolved).toBe(
      "chrome-extension://test-id/_favicon/?pageUrl=https%3A%2F%2Fgithub.com&size=32",
    );
    expect(getCachedLocalFavicon("github.com")).toBe(resolved);
    expect(getCachedLocalFavicon("GITHUB.COM")).toBe(resolved);

    const callsAfterFirst = fetchMock.mock.calls.length;
    const second = await lookupLocalCachedFavicon("github.com", 32);
    expect(second).toBe(resolved);
    expect(fetchMock.mock.calls.length).toBe(callsAfterFirst);
  });

  it("caches null when only the default globe placeholder is returned", async () => {
    const fetchMock = vi.fn(async () => makeBinaryResponse([1, 2, 3, 4]));
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(getCachedLocalFavicon("uncached.example")).toBeUndefined();

    const resolved = await lookupLocalCachedFavicon("uncached.example", 32);
    expect(resolved).toBeNull();
    expect(getCachedLocalFavicon("uncached.example")).toBeNull();
  });

  it("deduplicates concurrent in-flight lookups for the same domain", async () => {
    let releaseDomainFetch!: () => void;
    const domainGate = new Promise<void>((resolve) => {
      releaseDomainFetch = resolve;
    });

    const fetchMock = vi.fn(async (input: string | URL | Request) => {
      const url = String(input);
      if (url.includes("fme-uncached-probe.invalid")) {
        return makeBinaryResponse([1, 2, 3, 4]);
      }
      await domainGate;
      return makeBinaryResponse([42, 43, 44, 45]);
    });
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    const p1 = lookupLocalCachedFavicon("linear.app", 32);
    const p2 = lookupLocalCachedFavicon("LINEAR.APP", 32);
    const p3 = lookupLocalCachedFavicon("linear.app", 32);

    expect(p1).toBe(p2);
    expect(p2).toBe(p3);

    releaseDomainFetch();
    const [r1, r2, r3] = await Promise.all([p1, p2, p3]);

    expect(r1).toBe(
      "chrome-extension://test-id/_favicon/?pageUrl=https%3A%2F%2Flinear.app&size=32",
    );
    expect(r2).toBe(r1);
    expect(r3).toBe(r1);

    // 1 probe fetch + 1 candidate fetch total (not 3x!)
    expect(fetchMock).toHaveBeenCalledTimes(2);
  });

  it("seeds safe data:image/ URLs and rejects remote or unsafe schemes", () => {
    const pngDataUrl = "data:image/png;base64,iVBORw0KGgo=";
    const svgDataUrl = "data:image/svg+xml,<svg xmlns='http://www.w3.org/2000/svg'/>";

    expect(seedLocalFavicon("GitHub.com", pngDataUrl)).toBe(true);
    expect(getCachedLocalFavicon("github.com")).toBe(pngDataUrl);

    expect(seedLocalFavicon("linear.app", svgDataUrl)).toBe(true);
    expect(getCachedLocalFavicon("LINEAR.APP")).toBe(svgDataUrl);

    expect(seedLocalFavicon("remote.example", "https://remote.example/favicon.ico")).toBe(false);
    expect(seedLocalFavicon("unsafe.example", "javascript:alert(1)")).toBe(false);
    expect(seedLocalFavicon("html.example", "data:text/html,<script>alert(1)</script>")).toBe(false);
    expect(seedLocalFavicon("empty.example", undefined)).toBe(false);

    expect(getCachedLocalFavicon("remote.example")).toBeUndefined();
    expect(getCachedLocalFavicon("unsafe.example")).toBeUndefined();
  });

  it("short-circuits /_favicon/ lookups on Firefox without fetching or caching null", async () => {
    vi.stubGlobal("browser", {
      sidebarAction: {
        open: vi.fn(),
        close: vi.fn(),
        toggle: vi.fn(),
      },
    });
    const fetchMock = vi.fn();
    globalThis.fetch = fetchMock as unknown as typeof fetch;

    expect(getLocalFaviconEndpoint("https://example.com", 32)).toBe("");
    await expect(lookupLocalCachedFavicon("example.com", 32)).resolves.toBeNull();
    expect(fetchMock).not.toHaveBeenCalled();

    // Unseeded lookup on Firefox must not permanently cache null, so a later tab seed works.
    expect(getCachedLocalFavicon("example.com")).toBeUndefined();

    const seededUrl = "data:image/png;base64,AAAA";
    expect(seedLocalFavicon("example.com", seededUrl)).toBe(true);
    await expect(lookupLocalCachedFavicon("example.com", 32)).resolves.toBe(seededUrl);
    expect(fetchMock).not.toHaveBeenCalled();
  });
});
