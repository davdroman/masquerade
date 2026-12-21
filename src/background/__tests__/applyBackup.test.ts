import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { BACKUP_FORMAT, BACKUP_VERSION, type ApplyBackupResponse } from "../../lib/backup";

type MessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean | undefined;

type PermissionListener = () => void;

describe("background FME_APPLY_BACKUP handler", () => {
  let localStore: Record<string, unknown>;
  let hostPermissionGranted: boolean;
  let messageListeners: MessageListener[];
  let permissionsAddedListeners: PermissionListener[];
  let registeredScripts: Array<{ id: string }>;
  const originalChrome = globalThis.chrome;

  beforeEach(async () => {
    vi.resetModules();
    localStore = {};
    hostPermissionGranted = false;
    messageListeners = [];
    permissionsAddedListeners = [];
    registeredScripts = [];

    globalThis.chrome = {
      runtime: {
        id: "test-extension-id",
        getURL: (p: string) => `chrome-extension://test-extension-id/${p}`,
        onInstalled: { addListener: vi.fn() },
        onStartup: { addListener: vi.fn() },
        onMessage: {
          addListener: (fn: MessageListener) => {
            messageListeners.push(fn);
          },
        },
      },
      i18n: {
        getMessage: (key: string) => key,
      },
      storage: {
        local: {
          get: async (keys?: string | string[] | null) => {
            if (typeof keys === "string") {
              return { [keys]: localStore[keys] };
            }
            if (Array.isArray(keys)) {
              const out: Record<string, unknown> = {};
              for (const key of keys) {
                out[key] = localStore[key];
              }
              return out;
            }
            return { ...localStore };
          },
          set: async (items: Record<string, unknown>) => {
            Object.assign(localStore, items);
          },
          remove: async (keys: string | string[]) => {
            const list = Array.isArray(keys) ? keys : [keys];
            for (const key of list) {
              delete localStore[key];
            }
          },
        },
        sync: {
          get: async () => ({}),
          set: async () => {},
          remove: async () => {},
        },
        onChanged: {
          addListener: vi.fn(),
          removeListener: vi.fn(),
        },
      },
      permissions: {
        contains: async () => hostPermissionGranted,
        request: async () => hostPermissionGranted,
        remove: async () => true,
        onAdded: {
          addListener: (fn: PermissionListener) => {
            permissionsAddedListeners.push(fn);
          },
        },
        onRemoved: {
          addListener: vi.fn(),
        },
      },
      scripting: {
        getRegisteredContentScripts: async () => registeredScripts,
        registerContentScripts: async (scripts: Array<{ id: string }>) => {
          registeredScripts = [...scripts];
        },
        updateContentScripts: async (scripts: Array<{ id: string }>) => {
          registeredScripts = [...scripts];
        },
        unregisterContentScripts: async () => {
          registeredScripts = [];
        },
        executeScript: async () => [],
      },
      tabs: {
        query: async () => [],
      },
      action: {
        setPopup: async () => {},
        onClicked: { addListener: vi.fn() },
      },
      contextMenus: {
        removeAll: (cb?: () => void) => cb?.(),
        create: (_props: unknown, cb?: () => void) => cb?.(),
        onClicked: { addListener: vi.fn() },
      },
    } as unknown as typeof chrome;

    await import("../index");
  });

  afterEach(() => {
    globalThis.chrome = originalChrome;
  });

  const dummyBackupJson = JSON.stringify({
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: false,
    exportedAt: "2026-12-21T00:00:00.000Z",
    accounts: [
      {
        id: "dummy-acc-1",
        label: "Personal",
        username: "dummy@example.com",
        apiToken: "fmu1-dummy-token-0000",
        jmapAccountId: "u-dummy-1",
        apiUrl: "https://api.fastmail.com/jmap/api/",
        addedAt: "2026-01-01T00:00:00.000Z",
      },
    ],
    selectedAccountId: "dummy-acc-1",
    settings: {
      displayMode: "popup",
      remoteFaviconFallback: false,
      theme: "dark",
      inlineEmailHelper: true,
      inlineShowExisting: true,
      autoPrefixAddresses: true,
    },
  });

  it("persists dummy backup accounts and enables inline helper after permissions.onAdded even if popup closes", async () => {
    const listener = messageListeners[0];
    expect(listener).toBeDefined();

    const response = await new Promise<ApplyBackupResponse>((resolve) => {
      const handled = listener!(
        { type: "FME_APPLY_BACKUP", rawJson: dummyBackupJson },
        {
          id: "test-extension-id",
          url: "chrome-extension://test-extension-id/popup.html",
        } as chrome.runtime.MessageSender,
        (res) => resolve(res as ApplyBackupResponse),
      );
      expect(handled).toBe(true);
    });

    expect(response.ok).toBe(true);
    if (!response.ok) return;
    expect(response.result.added).toBe(1);
    expect(response.result.data.accounts).toHaveLength(1);
    expect(response.result.data.accounts[0]!.username).toBe("dummy@example.com");
    expect(response.result.data.settings.inlineEmailHelper).toBe(false);
    expect(response.result.needsInlinePermission).toBe(true);

    // Simulate the user clicking Allow on the native permission prompt after the popup already closed.
    hostPermissionGranted = true;
    for (const onAdded of permissionsAddedListeners) {
      onAdded();
    }
    await vi.waitFor(() => {
      const savedSettings = localStore.extension_settings as { inlineEmailHelper?: boolean };
      expect(savedSettings?.inlineEmailHelper).toBe(true);
    });

    const savedAccounts = localStore.fastmail_accounts as Array<{ username: string }>;
    expect(savedAccounts).toHaveLength(1);
    expect(savedAccounts[0]!.username).toBe("dummy@example.com");
  });

  it("rejects FME_APPLY_BACKUP messages sent from content scripts", () => {
    const listener = messageListeners[0];
    expect(listener).toBeDefined();
    const sendResponse = vi.fn();

    const handled = listener!(
      { type: "FME_APPLY_BACKUP", rawJson: dummyBackupJson },
      {
        id: "test-extension-id",
        tab: { id: 42 } as chrome.tabs.Tab,
        url: "https://evil.example/",
      } as chrome.runtime.MessageSender,
      sendResponse,
    );

    expect(handled).toBe(false);
    expect(sendResponse).not.toHaveBeenCalled();
    expect(localStore.fastmail_accounts).toBeUndefined();
  });
});
