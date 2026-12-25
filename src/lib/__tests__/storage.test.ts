import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_FORMAT, BACKUP_VERSION, type BackupPayload } from "../backup";
import {
  DEFAULT_SETTINGS,
  INLINE_HELPER_PROMPT_KEY,
  SYNC_ACCOUNTS_KEY,
  SYNC_SELECTED_ACCOUNT_KEY,
  SYNC_SETTINGS_KEY,
  addAccount,
  applyBackupToStorage,
  clearChromeSyncData,
  disableChromeSync,
  enableChromeSync,
  hasChromeSyncData,
  loadInlineHelperPromptState,
  loadMaskedEmailsCache,
  loadStorage,
  onChromeSyncChanged,
  onInlineHelperPromptStateChanged,
  onMaskedEmailsCacheChanged,
  parseMaskedEmailsCache,
  parseSettings,
  pullChromeSyncIntoLocal,
  removeAccount,
  renameAccount,
  reorderAccountList,
  reorderAccounts,
  saveAccounts,
  saveInlineHelperPromptState,
  saveMaskedEmailsCache,
  saveSelectedAccountId,
  updateAccountMaskDomains,
  updateSettings,
  upsertCachedMaskedEmail,
} from "../storage";
import type { FastmailAccount, MaskedEmail } from "../types";

function createMockArea(
  initial: Record<string, unknown>,
  areaName: "local" | "sync",
  emitChanges: (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => void,
) {
  const store: Record<string, unknown> = structuredClone(initial);

  const area = {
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
      emitChanges(changes, areaName);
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
      emitChanges(changes, areaName);
    }),
  };

  return { store, area };
}

function createMockChromeStorage(
  initialLocal: Record<string, unknown> = {},
  initialSync: Record<string, unknown> = {},
) {
  const listeners = new Set<
    (changes: Record<string, { oldValue?: unknown; newValue?: unknown }>, areaName: string) => void
  >();

  const emitChanges = (
    changes: Record<string, { oldValue?: unknown; newValue?: unknown }>,
    areaName: string,
  ) => {
    if (Object.keys(changes).length === 0) return;
    for (const listener of listeners) {
      listener(structuredClone(changes), areaName);
    }
  };

  const localMock = createMockArea(initialLocal, "local", emitChanges);
  const syncMock = createMockArea(initialSync, "sync", emitChanges);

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

  return {
    store: localMock.store,
    local: localMock.area,
    syncStore: syncMock.store,
    sync: syncMock.area,
    onChanged,
  };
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

const EXTRA_ACCOUNT: FastmailAccount = {
  id: "acc-side",
  label: "Side Project",
  username: "side@example.com",
  apiToken: "token-side",
  jmapAccountId: "u3",
  apiUrl: "https://api.fastmail.com/jmap/api/",
  addedAt: "2026-02-01T00:00:00Z",
};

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
  it("defaults theme, inline helper, and chromeSyncEnabled settings when missing or invalid", () => {
    expect(parseSettings(undefined)).toEqual(DEFAULT_SETTINGS);
    expect(DEFAULT_SETTINGS.inlineEmailHelper).toBe(false);
    expect(DEFAULT_SETTINGS.inlineShowExisting).toBe(true);
    expect(DEFAULT_SETTINGS.autoPrefixAddresses).toBe(false);
    expect(DEFAULT_SETTINGS.chromeSyncEnabled).toBe(false);
    expect(parseSettings({ displayMode: "popup", theme: "sepia" })).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
      chromeSyncEnabled: false,
    });
  });

  it("preserves explicit light, dark, and system theme values", () => {
    expect(parseSettings({ theme: "light" }).theme).toBe("light");
    expect(parseSettings({ theme: "dark" }).theme).toBe("dark");
    expect(parseSettings({ theme: "system" }).theme).toBe("system");
  });

  it("preserves explicit inline helper and chromeSyncEnabled settings and defaults missing fields", () => {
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
      autoPrefixAddresses: false,
      chromeSyncEnabled: false,
    });

    expect(
      parseSettings({
        inlineEmailHelper: true,
        inlineShowExisting: false,
        autoPrefixAddresses: true,
        chromeSyncEnabled: true,
      }),
    ).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "system",
      inlineEmailHelper: true,
      inlineShowExisting: false,
      autoPrefixAddresses: true,
      chromeSyncEnabled: true,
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
        sync: mockStorage.sync,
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

  it("defaults missing inline and chromeSyncEnabled settings on loadStorage and updateSettings", async () => {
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
      autoPrefixAddresses: false,
      chromeSyncEnabled: false,
    });

    const updated = await updateSettings({ inlineEmailHelper: true });
    expect(updated).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
      chromeSyncEnabled: false,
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

describe("opt-in Chrome Sync", () => {
  let mockStorage: ReturnType<typeof createMockChromeStorage>;

  beforeEach(() => {
    mockStorage = createMockChromeStorage();
    vi.stubGlobal("chrome", {
      storage: {
        local: mockStorage.local,
        sync: mockStorage.sync,
        onChanged: mockStorage.onChanged,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("never touches chrome.storage.sync when chromeSyncEnabled is false", async () => {
    await saveAccounts([SAMPLE_ACCOUNTS[0]!]);
    await saveSelectedAccountId("acc-personal");
    await updateSettings({ theme: "dark", displayMode: "popup" });
    await addAccount({
      label: "Work",
      username: "alex@acme.example",
      apiToken: "token-work",
      jmapAccountId: "u2",
      apiUrl: "https://api.fastmail.com/jmap/api/",
    });
    await renameAccount("acc-personal", "Personal Main");
    await reorderAccounts(0, 1);
    await updateAccountMaskDomains({ "acc-personal": "relay.example.com" });
    await removeAccount("acc-personal");

    expect(mockStorage.sync.get).not.toHaveBeenCalled();
    expect(mockStorage.sync.set).not.toHaveBeenCalled();
    expect(mockStorage.sync.remove).not.toHaveBeenCalled();
    expect(mockStorage.syncStore).toEqual({});
  });

  it("enableChromeSync pulls accounts, settings, and selectedAccountId into an empty profile", async () => {
    mockStorage.syncStore[SYNC_ACCOUNTS_KEY] = structuredClone(SAMPLE_ACCOUNTS);
    mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY] = "acc-work";
    mockStorage.syncStore[SYNC_SETTINGS_KEY] = {
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: false,
    };

    expect(await hasChromeSyncData()).toBe(true);

    const result = await enableChromeSync();
    expect(result.pulledCount).toBe(2);
    expect(result.pushedCount).toBe(2);
    expect(result.data.accounts).toEqual(SAMPLE_ACCOUNTS);
    expect(result.data.selectedAccountId).toBe("acc-work");
    expect(result.data.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: false,
      autoPrefixAddresses: false,
      chromeSyncEnabled: true,
    });

    expect(await loadStorage()).toEqual(result.data);
  });

  it("enableChromeSync pushes local accounts and syncable settings when sync is empty", async () => {
    await saveAccounts(SAMPLE_ACCOUNTS);
    await saveSelectedAccountId("acc-work");
    await updateSettings({ theme: "light", displayMode: "popup" });

    expect(await hasChromeSyncData()).toBe(false);

    const result = await enableChromeSync();
    expect(result.pulledCount).toBe(0);
    expect(result.pushedCount).toBe(2);
    expect(result.data.settings.chromeSyncEnabled).toBe(true);

    expect(mockStorage.syncStore[SYNC_ACCOUNTS_KEY]).toEqual(SAMPLE_ACCOUNTS);
    expect(mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY]).toBe("acc-work");
    expect(mockStorage.syncStore[SYNC_SETTINGS_KEY]).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "light",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
    });
    expect(mockStorage.syncStore[SYNC_SETTINGS_KEY]).not.toHaveProperty("chromeSyncEnabled");
  });

  it("enableChromeSync merges accounts when both local and sync have accounts and keeps local settings", async () => {
    await saveAccounts([SAMPLE_ACCOUNTS[0]!]);
    await saveSelectedAccountId("acc-personal");
    await updateSettings({ theme: "dark", displayMode: "popup" });

    mockStorage.syncStore[SYNC_ACCOUNTS_KEY] = [
      {
        ...SAMPLE_ACCOUNTS[0]!,
        id: "remote-personal-id",
        label: "Personal (Synced)",
        apiToken: "token-personal-synced",
      },
      EXTRA_ACCOUNT,
    ];
    mockStorage.syncStore[SYNC_SETTINGS_KEY] = {
      displayMode: "sidepanel",
      remoteFaviconFallback: true,
      theme: "light",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    };

    const result = await enableChromeSync();
    expect(result.pulledCount).toBe(1);
    expect(result.pushedCount).toBe(2);
    expect(result.data.accounts).toEqual([
      {
        ...SAMPLE_ACCOUNTS[0]!,
        label: "Personal (Synced)",
        apiToken: "token-personal-synced",
      },
      EXTRA_ACCOUNT,
    ]);
    // Keeps local settings while turning chromeSyncEnabled on.
    expect(result.data.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
      chromeSyncEnabled: true,
    });
    // Merged state pushed back to sync.
    expect(mockStorage.syncStore[SYNC_ACCOUNTS_KEY]).toEqual(result.data.accounts);
    expect(mockStorage.syncStore[SYNC_SETTINGS_KEY]).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
    });
  });

  it("mirrors account and setting mutations to chrome.storage.sync when enabled and survives sync errors", async () => {
    await saveAccounts([SAMPLE_ACCOUNTS[0]!]);
    await saveSelectedAccountId("acc-personal");
    await enableChromeSync();

    const afterAdd = await addAccount({
      label: "Work",
      username: "alex@acme.example",
      apiToken: "token-work",
      jmapAccountId: "u2",
      apiUrl: "https://api.fastmail.com/jmap/api/",
    });
    expect(mockStorage.syncStore[SYNC_ACCOUNTS_KEY]).toEqual(afterAdd.accounts);
    expect(mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY]).toBe(afterAdd.selectedAccountId);

    const afterRename = await renameAccount("acc-personal", "Home");
    expect((mockStorage.syncStore[SYNC_ACCOUNTS_KEY] as FastmailAccount[])[0]!.label).toBe("Home");
    expect(afterRename.accounts[0]!.label).toBe("Home");

    await reorderAccounts(0, 1);
    expect((mockStorage.syncStore[SYNC_ACCOUNTS_KEY] as FastmailAccount[])[1]!.id).toBe(
      "acc-personal",
    );

    await updateAccountMaskDomains({ "acc-personal": "home.relay.example" });
    const syncedPersonal = (mockStorage.syncStore[SYNC_ACCOUNTS_KEY] as FastmailAccount[]).find(
      (a) => a.id === "acc-personal",
    );
    expect(syncedPersonal?.defaultMaskDomain).toBe("home.relay.example");

    await updateSettings({ theme: "dark", remoteFaviconFallback: true });
    expect(mockStorage.syncStore[SYNC_SETTINGS_KEY]).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
    });

    await removeAccount("acc-personal");
    expect((mockStorage.syncStore[SYNC_ACCOUNTS_KEY] as FastmailAccount[]).map((a) => a.id)).toEqual(
      [afterAdd.selectedAccountId],
    );

    // Sync quota failure must not break local writes.
    mockStorage.sync.set.mockRejectedValueOnce(new Error("QUOTA_BYTES quota exceeded"));
    const updated = await updateSettings({ theme: "light" });
    expect(updated.theme).toBe("light");
    expect((await loadStorage()).settings.theme).toBe("light");
  });

  it("pullChromeSyncIntoLocal updates local when enabled, is a no-op when disabled or already equal", async () => {
    mockStorage.syncStore[SYNC_ACCOUNTS_KEY] = structuredClone(SAMPLE_ACCOUNTS);
    mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY] = "acc-work";
    mockStorage.syncStore[SYNC_SETTINGS_KEY] = {
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: false,
    };

    // Disabled by default -> no-op.
    expect(await pullChromeSyncIntoLocal()).toBeNull();
    expect((await loadStorage()).accounts).toEqual([]);

    // Enable sync (pulls initial state).
    await enableChromeSync();
    mockStorage.local.set.mockClear();
    mockStorage.local.remove.mockClear();

    // Already equal -> no-op and zero local writes (prevents loops).
    expect(await pullChromeSyncIntoLocal()).toBeNull();
    expect(mockStorage.local.set).not.toHaveBeenCalled();
    expect(mockStorage.local.remove).not.toHaveBeenCalled();

    // Another device updates sync -> pulls cleanly into local.
    mockStorage.syncStore[SYNC_ACCOUNTS_KEY] = [...SAMPLE_ACCOUNTS, EXTRA_ACCOUNT];
    mockStorage.syncStore[SYNC_SETTINGS_KEY] = {
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "light",
      inlineEmailHelper: false,
      inlineShowExisting: true,
    };
    mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY] = EXTRA_ACCOUNT.id;

    const pulled = await pullChromeSyncIntoLocal();
    expect(pulled).not.toBeNull();
    expect(pulled!.accounts).toEqual([...SAMPLE_ACCOUNTS, EXTRA_ACCOUNT]);
    expect(pulled!.selectedAccountId).toBe(EXTRA_ACCOUNT.id);
    expect(pulled!.settings).toEqual({
      displayMode: "sidepanel",
      remoteFaviconFallback: false,
      theme: "light",
      inlineEmailHelper: false,
      inlineShowExisting: true,
      autoPrefixAddresses: false,
      chromeSyncEnabled: true,
    });
    // Does not mirror back to sync.
    expect(mockStorage.sync.set).not.toHaveBeenCalled();
  });

  it("disableChromeSync and clearChromeSyncData preserve local accounts", async () => {
    await saveAccounts(SAMPLE_ACCOUNTS);
    await saveSelectedAccountId("acc-personal");
    await enableChromeSync();

    const disabledSettings = await disableChromeSync();
    expect(disabledSettings.chromeSyncEnabled).toBe(false);
    // Remote sync data is still present after merely disabling.
    expect(mockStorage.syncStore[SYNC_ACCOUNTS_KEY]).toEqual(SAMPLE_ACCOUNTS);

    await clearChromeSyncData();
    expect(mockStorage.syncStore).toEqual({});
    expect(await hasChromeSyncData()).toBe(false);

    // Local accounts remain intact.
    const local = await loadStorage();
    expect(local.accounts).toEqual(SAMPLE_ACCOUNTS);
    expect(local.selectedAccountId).toBe("acc-personal");
  });

  it("onChromeSyncChanged notifies only on sync area changes to synced keys", async () => {
    const callback = vi.fn();
    const unsubscribe = onChromeSyncChanged(callback);

    await mockStorage.local.set({ [SYNC_ACCOUNTS_KEY]: SAMPLE_ACCOUNTS });
    expect(callback).not.toHaveBeenCalled();

    await mockStorage.sync.set({ unrelated_key: "value" });
    expect(callback).not.toHaveBeenCalled();

    await mockStorage.sync.set({ [SYNC_ACCOUNTS_KEY]: SAMPLE_ACCOUNTS });
    expect(callback).toHaveBeenCalledTimes(1);

    await mockStorage.sync.set({ [SYNC_SETTINGS_KEY]: { theme: "dark" } });
    expect(callback).toHaveBeenCalledTimes(2);

    unsubscribe();
    await mockStorage.sync.set({ [SYNC_SELECTED_ACCOUNT_KEY]: "acc-work" });
    expect(callback).toHaveBeenCalledTimes(2);
  });
});

describe("applyBackupToStorage", () => {
  let mockStorage: ReturnType<typeof createMockChromeStorage>;

  const sampleBackup: BackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: false,
    exportedAt: "2026-12-15T12:00:00Z",
    accounts: [
      {
        ...SAMPLE_ACCOUNTS[0]!,
        id: "backup-personal-id",
        label: "Personal (From Backup)",
        apiToken: "token-from-backup",
      },
      SAMPLE_ACCOUNTS[1]!,
    ],
    selectedAccountId: "acc-work",
    settings: {
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: false,
      autoPrefixAddresses: false,
    },
  };

  beforeEach(() => {
    mockStorage = createMockChromeStorage();
    vi.stubGlobal("chrome", {
      storage: {
        local: mockStorage.local,
        sync: mockStorage.sync,
        onChanged: mockStorage.onChanged,
      },
    });
  });

  afterEach(() => {
    vi.unstubAllGlobals();
  });

  it("imports into an empty profile, respects canEnableInline=false, and does not touch sync when disabled", async () => {
    const result = await applyBackupToStorage(sampleBackup, { canEnableInline: false });

    expect(result.added).toBe(2);
    expect(result.updated).toBe(0);
    expect(result.needsInlinePermission).toBe(true);
    expect(result.data.selectedAccountId).toBe("acc-work");
    expect(result.data.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: false,
      inlineShowExisting: false,
      autoPrefixAddresses: false,
      chromeSyncEnabled: false,
    });
    expect(mockStorage.sync.set).not.toHaveBeenCalled();
  });

  it("merges with existing accounts, enables inline when permitted, and mirrors to sync if enabled", async () => {
    await saveAccounts([SAMPLE_ACCOUNTS[0]!]);
    await saveSelectedAccountId("acc-personal");
    await enableChromeSync();
    mockStorage.sync.set.mockClear();

    const result = await applyBackupToStorage(sampleBackup, { canEnableInline: true });

    expect(result.added).toBe(1);
    expect(result.updated).toBe(1);
    expect(result.needsInlinePermission).toBe(false);
    // Preserves existing local selection when local already had accounts.
    expect(result.data.selectedAccountId).toBe("acc-personal");
    // Preserves existing local id on updated account.
    expect(result.data.accounts[0]!.id).toBe("acc-personal");
    expect(result.data.accounts[0]!.label).toBe("Personal (From Backup)");
    expect(result.data.accounts[0]!.apiToken).toBe("token-from-backup");
    expect(result.data.accounts[1]!.id).toBe("acc-work");
    expect(result.data.settings).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: false,
      autoPrefixAddresses: false,
      chromeSyncEnabled: true,
    });

    // Mirrored to Chrome Sync because chromeSyncEnabled was true.
    expect(mockStorage.syncStore[SYNC_ACCOUNTS_KEY]).toEqual(result.data.accounts);
    expect(mockStorage.syncStore[SYNC_SELECTED_ACCOUNT_KEY]).toBe("acc-personal");
    expect(mockStorage.syncStore[SYNC_SETTINGS_KEY]).toEqual({
      displayMode: "popup",
      remoteFaviconFallback: true,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: false,
      autoPrefixAddresses: false,
    });
  });

  it("tracks new-user autofill prompt state across account setup, backup import, sync, enable, and dismiss", async () => {
    const promptChanges: Array<string | null> = [];
    const unsubscribe = onInlineHelperPromptStateChanged((state) => {
      promptChanges.push(state);
    });

    // Existing/empty profile starts with no prompt.
    expect(await loadInlineHelperPromptState()).toBeNull();

    // Adding the first account when inline helper is off triggers the onboarding autofill prompt.
    await addAccount({
      label: "Personal",
      username: "alex@example.com",
      apiToken: "fmu1-token-1",
      jmapAccountId: "u-1",
      apiUrl: "https://api.fastmail.com/jmap/api/",
    });
    expect(await loadInlineHelperPromptState()).toBe("onboarding");
    expect(mockStorage.store[INLINE_HELPER_PROMPT_KEY]).toBe("onboarding");

    // Dismissing persists and prevents re-prompting on subsequent account adds or imports with inline off.
    await saveInlineHelperPromptState("dismissed");
    expect(await loadInlineHelperPromptState()).toBe("dismissed");

    const backupWithoutInline: BackupPayload = {
      ...sampleBackup,
      settings: {
        ...sampleBackup.settings,
        inlineEmailHelper: false,
      },
    };
    await applyBackupToStorage(backupWithoutInline, { canEnableInline: false });
    expect(await loadInlineHelperPromptState()).toBe("dismissed");

    // Importing a backup that explicitly wants inline helper without permission still shows the permission prompt.
    await applyBackupToStorage(sampleBackup, { canEnableInline: false });
    expect(await loadInlineHelperPromptState()).toBe("permission");

    // Enabling inline helper automatically marks the prompt dismissed.
    await updateSettings({ inlineEmailHelper: true });
    expect(await loadInlineHelperPromptState()).toBe("dismissed");

    // Fresh profile importing settings with inline helper off gets the onboarding prompt.
    await saveInlineHelperPromptState(null);
    await applyBackupToStorage(backupWithoutInline, { canEnableInline: false });
    expect(await loadInlineHelperPromptState()).toBe("onboarding");

    // Explicitly turning inline helper off in Settings also marks the prompt dismissed.
    await saveInlineHelperPromptState(null);
    await updateSettings({ inlineEmailHelper: false });
    expect(await loadInlineHelperPromptState()).toBe("dismissed");

    expect(promptChanges).toEqual([
      "onboarding",
      "dismissed",
      "permission",
      "dismissed",
      null,
      "onboarding",
      null,
      "dismissed",
    ]);
    unsubscribe();
  });
});
