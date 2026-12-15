/// <reference types="vite/client" />
import { afterEach, describe, expect, it, vi } from "vitest";
import manifestRaw from "../../../public/manifest.json?raw";
import {
  formatFallbackMessage,
  getUiLanguage,
  parseMessageSlots,
  t,
  type MessageKey,
} from "../i18n";

const localeMessageFiles = import.meta.glob<string>(
  "../../../public/_locales/*/messages.json",
  { eager: true, query: "?raw", import: "default" },
);

/**
 * Official locale codes supported by Chrome Extensions / Chrome Web Store.
 * https://developer.chrome.com/docs/extensions/reference/api/i18n#locales
 */
const CHROME_SUPPORTED_LOCALES = new Set([
  "am",
  "ar",
  "bg",
  "bn",
  "ca",
  "cs",
  "da",
  "de",
  "el",
  "en",
  "en_AU",
  "en_GB",
  "en_US",
  "es",
  "es_419",
  "et",
  "fa",
  "fi",
  "fil",
  "fr",
  "gu",
  "he",
  "hi",
  "hr",
  "hu",
  "id",
  "it",
  "ja",
  "kn",
  "ko",
  "lt",
  "lv",
  "ml",
  "mr",
  "ms",
  "nl",
  "no",
  "pl",
  "pt_BR",
  "pt_PT",
  "ro",
  "ru",
  "sk",
  "sl",
  "sr",
  "sv",
  "sw",
  "ta",
  "te",
  "th",
  "tr",
  "uk",
  "vi",
  "zh_CN",
  "zh_TW",
]);

function extractLocaleCode(filePath: string): string {
  const match = /_locales\/([^/]+)\/messages\.json$/.exec(filePath);
  if (!match?.[1]) {
    throw new Error(`Unexpected locale file path: ${filePath}`);
  }
  return match[1];
}

function extractPlaceholders(message: string): string[] {
  const found = new Set<string>();
  const regex = /\$\$|\$([1-9])/g;
  let match: RegExpExecArray | null;
  while ((match = regex.exec(message)) !== null) {
    if (match[1]) {
      found.add(`$${match[1]}`);
    }
  }
  return Array.from(found).sort();
}

describe("i18n helper", () => {
  const originalChrome = globalThis.chrome;

  afterEach(() => {
    if (originalChrome === undefined) {
      delete (globalThis as Record<string, unknown>).chrome;
    } else {
      globalThis.chrome = originalChrome;
    }
  });

  it("formats positional substitutions and $$ escapes in fallback mode", () => {
    expect(formatFallbackMessage("Hello $1 and $2!", ["Alice", "Bob"])).toBe(
      "Hello Alice and Bob!",
    );
    expect(formatFallbackMessage("Only $1", "one")).toBe("Only one");
    expect(formatFallbackMessage("Price is $$5 for $1", ["mask"])).toBe("Price is $5 for mask");
    expect(formatFallbackMessage("Missing $2 stays empty: [$1/$2]", ["ok"])).toBe(
      "Missing  stays empty: [ok/]",
    );
    // Single-pass safety: substitution values containing $1 / $$ must not be re-expanded.
    expect(formatFallbackMessage("Search: $1 ($2)", ["$2", "$$literal"])).toBe(
      "Search: $2 ($$literal)",
    );
  });

  it("falls back to English messages when chrome.i18n is unavailable", () => {
    delete (globalThis as Record<string, unknown>).chrome;
    expect(t("newMaskButton")).toBe("+ New");
    expect(t("allAccountsOption", ["3"])).toBe("All accounts (3)");
    expect(t("emptySearchResults", ["github"])).toBe('No masked emails match "github".');
  });

  it("delegates to chrome.i18n.getMessage when available and falls back on empty result", () => {
    const getMessage = vi.fn((key: string, subs?: string | string[]) => {
      if (key === "newMaskButton") return "+ Nuevo";
      if (key === "allAccountsOption") {
        const count = Array.isArray(subs) ? subs[0] : subs;
        return `Todas las cuentas (${count})`;
      }
      return "";
    });

    globalThis.chrome = {
      i18n: {
        getMessage,
        getUILanguage: () => "es-ES",
      },
    } as unknown as typeof chrome;

    expect(t("newMaskButton")).toBe("+ Nuevo");
    expect(t("allAccountsOption", ["2"])).toBe("Todas las cuentas (2)");
    expect(t("copy")).toBe("Copy");
    expect(getUiLanguage()).toBe("es-ES");
  });

  it("splits slotted messages cleanly even when placeholders are reordered", () => {
    const getMessage = vi.fn((_key: string, subs?: string | string[]) => {
      const arr = Array.isArray(subs) ? subs : [subs ?? ""];
      return `Start ${arr[1]} middle ${arr[0]} end`;
    });

    globalThis.chrome = {
      i18n: {
        getMessage,
        getUILanguage: () => "ja",
      },
    } as unknown as typeof chrome;

    expect(parseMessageSlots("accountTokenInstructions", 2)).toEqual([
      { type: "text", text: "Start " },
      { type: "slot", index: 1 },
      { type: "text", text: " middle " },
      { type: "slot", index: 0 },
      { type: "text", text: " end" },
    ]);
  });
});

describe("_locales catalog integrity", () => {
  const localesByCode = new Map<string, string>(
    Object.entries(localeMessageFiles).map(([filePath, raw]) => [extractLocaleCode(filePath), raw]),
  );
  const localeCodes = Array.from(localesByCode.keys()).sort();

  const enRaw = localesByCode.get("en");
  if (!enRaw) {
    throw new Error("Missing default locale file public/_locales/en/messages.json");
  }
  const enMessages = JSON.parse(enRaw) as Record<
    string,
    { message?: unknown; description?: unknown }
  >;
  const enKeys = Object.keys(enMessages);

  it("includes the default English locale with valid Chrome i18n keys", () => {
    expect(localeCodes).toContain("en");
    expect(enKeys.length).toBeGreaterThan(0);

    for (const key of enKeys) {
      expect(key).toMatch(/^[a-zA-Z0-9_]+$/);
      const entry = enMessages[key];
      expect(typeof entry?.message).toBe("string");
      expect((entry?.message as string).trim().length).toBeGreaterThan(0);
    }
  });

  it("resolves every __MSG_*__ key referenced in manifest.json", () => {
    const manifest = JSON.parse(manifestRaw) as { default_locale?: string };
    expect(manifest.default_locale).toBe("en");

    const refs = Array.from(manifestRaw.matchAll(/__MSG_([a-zA-Z0-9_]+)__/g), (m) => m[1]!);
    expect(refs.length).toBeGreaterThan(0);
    for (const key of refs) {
      expect(enKeys).toContain(key);
    }
  });

  it("validates every locale folder under public/_locales", () => {
    const enKeySet = new Set(enKeys);

    for (const locale of localeCodes) {
      expect(
        CHROME_SUPPORTED_LOCALES.has(locale),
        `Unsupported Chrome extension locale folder: "${locale}"`,
      ).toBe(true);

      const raw = localesByCode.get(locale)!;
      const parsed = JSON.parse(raw) as Record<string, { message?: unknown }>;
      const localeKeys = Object.keys(parsed);

      const missingKeys = enKeys.filter((k) => !Object.prototype.hasOwnProperty.call(parsed, k));
      expect(missingKeys, `Locale "${locale}" is missing keys`).toEqual([]);

      const extraKeys = localeKeys.filter((k) => !enKeySet.has(k));
      expect(extraKeys, `Locale "${locale}" has unknown/extra keys`).toEqual([]);

      for (const key of enKeys) {
        const entry = parsed[key];
        expect(
          typeof entry?.message === "string" && entry.message.trim().length > 0,
          `Locale "${locale}" key "${key}" must have a non-empty string message`,
        ).toBe(true);

        const expectedPlaceholders = extractPlaceholders(enMessages[key]!.message as string);
        const actualPlaceholders = extractPlaceholders(entry!.message as string);
        expect(
          actualPlaceholders,
          `Locale "${locale}" key "${key}" placeholder mismatch`,
        ).toEqual(expectedPlaceholders);
      }
    }
  });

  it("exposes every English key via typed MessageKey", () => {
    const sampleKey: MessageKey = "extDescription";
    expect(enKeys).toContain(sampleKey);
  });
});
