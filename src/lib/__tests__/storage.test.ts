import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  DEFAULT_SETTINGS,
  loadMaskedEmailsCache,
  loadStorage,
  onMaskedEmailsCacheChanged,
  parseMaskedEmailsCache,
  parseSettings,
  removeAccount,
  reorderAccountList,
  saveAccounts,
  saveMaskedEmailsCache,
  saveSelectedAccountId,
  updateSettings,
  upsertCachedMaskedEmail,
} from "../storage";
import type { FastmailAccount, MaskedEmail } from "../types";

function createMockChromeStorage(initial: Record<string, unknown> = {}) {
  const store: Record<string, unknown> = structuredClone(initial);
  const listeners = new Set<
    (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void
  >();

  const emitChanges = (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>) => {
    if (Object.keys(changes).length === 0) return;
    for (const listener of listeners) {
      listener(structuredClone(changes), "local");
    }
  };

  const local = {
    get: vi.fn(async (keys?: string | string[] | Record<string, unknown> | null) => {
      if (keys === null || keys === undefined) {
        return structuredClone(store);
      }
      if (typeof keys === "string") {
        return keys in store ? { [keys]: structuredClone(store[keys]) } : {};
      }
      if (Array.isArray(keys)) {
        const out: Record<string, unknown> = {};
        for (const key of keys) {
          if (key in store) out[key] = structuredClone(store[key]);
        }
        return out;
      }
      const out: Record<string, unknown> = {};
      for (const [key, fallback] of Object.entries(keys)) {
        out[key] = key in store ? structuredClone(store[key]) : fallback;
      }
      return out;
    }),
    set: vi.fn(async (items: Record<string, unknown>) => {
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const [key, value] of Object.entries(items)) {
        const oldValue = key in store ? structuredClone(store[key]) : undefined;
        const newValue = structuredClone(value);
        store[key] = newValue;
        changes[key] = { oldValue, newValue };
      }
      emitChanges(changes);
    }),
    remove: vi.fn(async (keys: string | string[]) => {
      const list = Array.isArray(keys) ? keys : [keys];
      const changes: Record<string, { oldValue?: unknown; newValue?: unknown }> = {};
      for (const key of list) {
        if (key in store) {
          changes[key] = { oldValue: structuredClone(store[key]), newValue: undefined };
          delete store[key];
        }
      }
      emitChanges(changes);
    }),
  };

  const onChanged = {
    addListener: vi.fn(
      (
        listener: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ) => {
        listeners.add(listener);
      },
    ),
    removeListener: vi.fn(
      (
        listener: (
          changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
          areaName: string,
        ) => void,
      ) => {
        listeners.delete(listener);
      },
    ),
  };

  return { store, local, onChanged };
}

const SAMPLE_MASK_PERSONAL: MaskedEmail = {
  id: "mask-1",
  email: "github.cobalt48@relay.example.com",
  state: "enabled",
  forDomain: "https://github.com",
  description: "GitHub",
  url: null,
  createdBy: "Fastmail Masked Email Extension",
  createdAt: "2026-11-20T14:22:00Z",
  lastMessageAt: "2026-12-10T09:15:00Z",
};

const SAMPLE_MASK_WORK: MaskedEmail = {
  id: "mask-2",
  email: "linear.orbit52@acme.example",
  state: "pending",
  forDomain: "https://linear.app",
  description: "Linear",
  url: null,
  createdBy: "Fastmail Masked Email Extension",
  createdAt: "2026-12-01T10:00:00Z",
  lastMessageAt: null,
};

const SAMPLE_ACCOUNTS: FastmailAccount[] = [
  {
    id: "acc-personal",
    label: "Personal",
    username: "alex@example.com",
    apiToken: "token-personal",
    jmapAccountId: "u1",
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2026-01-01T00:00:00Z",
  },
  {
    id: "acc-work",
    label: "Work",
    username: "alex@acme.example",
    apiToken: "token-work",
    jmapAccountId: "u2",
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2026-01-02T00:00:00Z",
  },
];

describe("reorderAccountList", () => {
  it("moves an item to a new index", () => {
    expect(reorderAccountList(["a", "b", "c"], 0, 2)).toEqual(["b", "c", "a"]);
    expect(reorderAccountList(["a", "b", "c"], 2, 0)).toEqual(["c", "a", "b"]);
    expect(reorderAccountList(["a", "b", "c"], 1, 0)).toEqual(["b", "a", "c"]);
  });

  it("returns an unchanged shallow copy for out-of-bounds or no-op moves", () => {
    const original = ["a", "b", "c"];
    expect(reorderAccountList(original, 1, 1)).toEqual(["a", "b", "c"]);
    expect(reorderAccountList(original, -1, 1)).toEqual(["a", "b", "c"]);
    expect(reorderAccountList(original, 0, 5)).toEqual(["a", "b", "c"]);
    expect(original).toEqual(["a", "b", "c"]);
  });
});

describe("parseSettings", () => {
  it("defaults theme and inline helper settings when missing or invalid", () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.inlineEmailHelper).toBe(false);
    expect(DEFAULT_SETTINGS.inlineShowExisting).toBe(true);
    expect(parseSettings({ displayMode: "popup", theme: "sepia" })).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    });
  });

  it("preserves explicit light, dark, and system theme values", () => {
    expect(parseSettings({ theme: "light" }).theme).toBe("light");
    expect(parseSettings({ theme: "dark" }).theme).toBe("dark");
    expect(parseSettings({ theme: "system" }).theme).toBe("system");
  });

  it("preserves explicit inline helper settings and defaults missing fields for existing users", () => {
    expect(
      parseSettings({
        displayMode: "sidepanel",
        remoteFaviconFallback: true,
        theme: "dark",
      }),
    ).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    });

    expect(
      parseSettings({
        inlineEmailHelper: true,
        inlineShowExisting: false,
      }),
    ).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: true,
      inlineShowExisting: false,
    });
  });
});

describe("parseMaskedEmailsCache", () => {
  it("returns an empty record for non-object or malformed roots", () => {
    expect(parseMaskedEmailsCache(undefined)).toEqual({});
    expect(parseMaskedEmailsCache(null)).toEqual({});
    expect(parseMaskedEmailsCache("corrupt")).toEqual({});
    expect(parseMaskedEmailsCache(123)).toEqual({});
    expect(parseMaskedEmailsCache([SAMPLE_MASK_PERSONAL])).toEqual({});
  });

  it("skips non-array account entries and malformed mask items while normalizing valid entries", () => {
    const raw = {
      "acc-personal": [
        SAMPLE_MASK_PERSONAL,
        null,
        "bad-entry",
        { id: "", email: "empty-id@example.com", state: "enabled" },
        { id: "missing-email", state: "enabled" },
        { id: "bad-state", email: "x@example.com", state: "archived" },
        {
          id: "minimal-valid",
          email: "minimal@example.com",
          state: "disabled",
          forDomain: 123,
          description: null,
          url: 42,
          createdBy: undefined,
          createdAt: false,
          lastMessageAt: 999,
        },
      ],
      "acc-empty": [],
      "acc-corrupt": { notAnArray: true },
      "acc-null": null,
    };

    expect(parseMaskedEmailsCache(raw)).toEqual({
      "acc-personal": [
        SAMPLE_MASK_PERSONAL,
        {
          id: "minimal-valid",
          email: "minimal@example.com",
          state: "disabled",
          forDomain: "",
          description: "",
          url: null,
          createdBy: "",
          createdAt: "",
          lastMessageAt: null,
        },
      ],
      "acc-empty": [],
    });
  });
});

describe("maskedEmailsCache storage & removeAccount cleanup", () => {
  let mockStorage: ReturnType<typeof createMockChromeStorage>;

  beforeEach(() => {
    mockStorage = createMockChromeStorage();
    vi.stubGlobal("chrome", {
      storage: {
        local: mockStorage.local,
        onChanged: mockStorage.onChanged,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("persists and reloads cached masked emails under maskedEmailsCache", async () => {
    expect(await loadMaskedEmailsCache()).toEqual({});

    const cache = {
      "acc-personal": [SAMPLE_MASK_PERSONAL],
      "acc-work": [SAMPLE_MASK_WORK],
    };
    await saveMaskedEmailsCache(cache);

    expect(mockStorage.store.maskedEmailsCache).toEqual(cache);
    expect(await loadMaskedEmailsCache()).toEqual(cache);
  });

  it("defensively recovers when chrome.storage.local contains malformed maskedEmailsCache data", async () => {
    mockStorage.store.maskedEmailsCache = {
      "acc-personal": [SAMPLE_MASK_PERSONAL, { bad: true }],
      "acc-broken": "not-an-array",
    };

    expect(await loadMaskedEmailsCache()).toEqual({
      "acc-personal": [SAMPLE_MASK_PERSONAL],
    });
  });

  it("deletes cached masks for the removed account while preserving other accounts", async () => {
    await saveAccounts(SAMPLE_ACCOUNTS);
    await saveSelectedAccountId("acc-personal");
    await saveMaskedEmailsCache({
      "acc-personal": [SAMPLE_MASK_PERSONAL],
      "acc-work": [SAMPLE_MASK_WORK],
    });

    const afterFirstRemoval = await removeAccount("acc-personal");
    expect(afterFirstRemoval.accounts.map((a) => a.id)).toEqual(["acc-work"]);
    expect(afterFirstRemoval.selectedAccountId).toBe("acc-work");
    expect(await loadMaskedEmailsCache()).toEqual({
      "acc-work": [SAMPLE_MASK_WORK],
    });
    expect(mockStorage.store.maskedEmailsCache).toEqual({
      "acc-work": [SAMPLE_MASK_WORK],
    });

    const afterLastRemoval = await removeAccount("acc-work");
    expect(afterLastRemoval.accounts).toEqual([]);
    expect(afterLastRemoval.selectedAccountId).toBeNull();
    expect(await loadMaskedEmailsCache()).toEqual({});
    expect(mockStorage.store.maskedEmailsCache).toEqual({});
  });

  it("upserts newly created or updated masked emails into maskedEmailsCache", async () => {
    await saveMaskedEmailsCache({
      "acc-personal": [SAMPLE_MASK_PERSONAL],
      "acc-work": [SAMPLE_MASK_WORK],
    });

    const created: MaskedEmail = {
      id: "mask-new",
      email: "stripe.mint12@relay.example.com",
      state: "enabled",
      forDomain: "https://stripe.com",
      description: "Stripe",
      url: null,
      createdBy: "Fastmail Masked Email Extension",
      createdAt: "2026-12-15T01:00:00Z",
      lastMessageAt: null,
    };

    await upsertCachedMaskedEmail("acc-personal", created);
    expect(await loadMaskedEmailsCache()).toEqual({
      "acc-personal": [created, SAMPLE_MASK_PERSONAL],
      "acc-work": [SAMPLE_MASK_WORK],
    });

    // Updating an existing mask ID replaces it without creating a duplicate.
    const updatedPersonal: MaskedEmail = {
      ...SAMPLE_MASK_PERSONAL,
      description: "GitHub Personal",
    };
    await upsertCachedMaskedEmail("acc-personal", updatedPersonal);
    expect((await loadMaskedEmailsCache())["acc-personal"]).toEqual([
      updatedPersonal,
      created,
    ]);

    // Creates a cache entry when account had none yet.
    await upsertCachedMaskedEmail("acc-brand-new", created);
    expect((await loadMaskedEmailsCache())["acc-brand-new"]).toEqual([created]);
  });

  it("defaults missing inline settings on loadStorage and updateSettings", async () => {
    mockStorage.store.extension_settings = {
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
    };

    const loaded = await loadStorage();
    expect(loaded.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    });

    const updated = await updateSettings({ inlineEmailHelper: true });
    expect(updated).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: true,
    });
  });

  it("notifies onMaskedEmailsCacheChanged listeners when background upserts a masked email", async () => {
    const onChange = vi.fn();
    const unsubscribe = onMaskedEmailsCacheChanged(onChange);

    // Unrelated storage writes should not fire the cache listener.
    await updateSettings({ theme: "dark" });
    expect(onChange).not.toHaveBeenCalled();

    await upsertCachedMaskedEmail("acc-personal", SAMPLE_MASK_PERSONAL);
    expect(onChange).toHaveBeenCalledTimes(1);
    expect(onChange).toHaveBeenLastCalledWith({
      "acc-personal": [SAMPLE_MASK_PERSONAL],
    });

    unsubscribe();
    await upsertCachedMaskedEmail("acc-work", SAMPLE_MASK_WORK);
    expect(onChange).toHaveBeenCalledTimes(1);
  });
});
