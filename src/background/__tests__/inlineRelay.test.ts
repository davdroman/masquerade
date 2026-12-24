import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import type { InlineContextResponse, InlineRelayResponse } from "../../lib/inlineProtocol";

type MessageListener = (
  message: unknown,
  sender: chrome.runtime.MessageSender,
  sendResponse: (response?: unknown) => void,
) => boolean | undefined;

type ContextMenuClickListener = (
  info: chrome.contextMenus.OnClickData,
  tab?: chrome.tabs.Tab,
) => void;

describe("background inline iframe delegation and subframe handling", () => {
  let localStore: Record<string, unknown>;
  let messageListeners: MessageListener[];
  let contextMenuListeners: ContextMenuClickListener[];
  let sentTabMessages: Array<{ tabId: number; frameId: number | undefined; message: unknown }>;
  let tabSendHandler: (
    tabId: number,
    message: unknown,
    options: { frameId?: number },
  ) => unknown;
  let executeScriptCalls: Array<{
    target: chrome.scripting.InjectionTarget;
    args: unknown[];
  }>;
  let executeScriptHandler: (
    injection: chrome.scripting.ScriptInjection<unknown[], unknown>,
  ) => Promise<Array<{ result: unknown }>>;
  const originalChrome = globalThis.chrome;
  const originalFetch = globalThis.fetch;

  beforeEach(async () => {
    vi.resetModules();
    localStore = {
      fastmail_accounts: [
        {
          id: "acc-1",
          label: "Personal",
          username: "user@example.com",
          apiToken: "fmu1-dummy-token-0000",
          jmapAccountId: "u-dummy-1",
          apiUrl: "https://api.fastmail.com/jmap/api/",
          defaultMaskDomain: "example.com",
          addedAt: "2026-01-01T00:00:00.000Z",
        },
      ],
      selected_account_id: "acc-1",
      extension_settings: {
        displayMode: "sidepanel",
        remoteFaviconFallback: false,
        theme: "dark",
        inlineEmailHelper: true,
        inlineShowExisting: false,
        autoPrefixAddresses: false,
        chromeSyncEnabled: false,
      },
    };
    messageListeners = [];
    contextMenuListeners = [];
    sentTabMessages = [];
    tabSendHandler = () => ({ ok: true });
    executeScriptCalls = [];
    executeScriptHandler = async (injection) => {
      executeScriptCalls.push({
        target: injection.target,
        args: ("args" in injection && injection.args ? injection.args : []) as unknown[],
      });
      return [{ result: true }];
    };

    globalThis.chrome = {
      runtime: {
        id: "test-extension-id",
        lastError: undefined,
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
        contains: async () => true,
        request: async () => true,
        remove: async () => true,
        onAdded: { addListener: vi.fn() },
        onRemoved: { addListener: vi.fn() },
      },
      scripting: {
        getRegisteredContentScripts: async () => [],
        registerContentScripts: async () => {},
        updateContentScripts: async () => {},
        unregisterContentScripts: async () => {},
        executeScript: (injection: chrome.scripting.ScriptInjection<unknown[], unknown>) =>
          executeScriptHandler(injection),
      },
      tabs: {
        query: async () => [],
        sendMessage: (
          tabId: number,
          message: unknown,
          options: { frameId?: number },
          cb?: (resp?: unknown) => void,
        ) => {
          sentTabMessages.push({ tabId, frameId: options?.frameId, message });
          const resp = tabSendHandler(tabId, message, options);
          cb?.(resp);
        },
      },
      action: {
        setPopup: async () => {},
        onClicked: { addListener: vi.fn() },
      },
      contextMenus: {
        removeAll: (cb?: () => void) => cb?.(),
        create: (_props: unknown, cb?: () => void) => cb?.(),
        onClicked: {
          addListener: (fn: ContextMenuClickListener) => {
            contextMenuListeners.push(fn);
          },
        },
      },
    } as unknown as typeof chrome;

    await import("../index");
  });

  afterEach(() => {
    globalThis.chrome = originalChrome;
    globalThis.fetch = originalFetch;
  });

  function dispatchMessage<T>(
    message: unknown,
    sender: Partial<chrome.runtime.MessageSender> = {},
  ): Promise<{ handled: boolean; response: T | undefined }> {
    return new Promise((resolve) => {
      const listener = messageListeners[0]!;
      let responded = false;
      const handled = Boolean(
        listener(
          message,
          { id: "test-extension-id", ...sender } as chrome.runtime.MessageSender,
          (response) => {
            responded = true;
            resolve({ handled: true, response: response as T });
          },
        ),
      );
      if (!handled && !responded) {
        resolve({ handled: false, response: undefined });
      }
    });
  }

  it("prefers sender.tab.url over iframe pageUrl for FME_GET_INLINE_CONTEXT from subframes", async () => {
    const { response } = await dispatchMessage<InlineContextResponse>(
      { type: "FME_GET_INLINE_CONTEXT", pageUrl: "https://forms.embed-vendor.test/signup" },
      { frameId: 7, tab: { id: 42, url: "https://www.backblaze.com/sign-up/cloud-storage" } as chrome.tabs.Tab },
    );

    expect(response?.ok).toBe(true);
    if (response?.ok) {
      expect(response.siteDomain).toBe("backblaze.com");
      expect(response.siteOrigin).toBe("https://www.backblaze.com");
      expect(response.suggestedDescription).toBe("Backblaze");
    }
  });

  it("relays subframe overlay delegation messages to frameId 0 with sourceFrameId", async () => {
    const dummyContext = {
      ok: true as const,
      enabled: true,
      showExisting: false,
      autoPrefixAddresses: false,
      theme: "dark" as const,
      siteDomain: "backblaze.com",
      siteOrigin: "https://www.backblaze.com",
      suggestedDescription: "Backblaze",
      accounts: [{ id: "acc-1", label: "Personal", username: "user@example.com" }],
      selectedAccountId: "acc-1",
      existingMasks: [],
    };

    const showRes = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_IFRAME_SHOW_OVERLAY",
        sessionId: "sess-1",
        pingId: "ping-1",
        context: dummyContext,
        inputVisible: true,
      },
      { frameId: 5, tab: { id: 99 } as chrome.tabs.Tab },
    );

    expect(showRes.response).toEqual({ ok: true });
    expect(sentTabMessages).toEqual([
      {
        tabId: 99,
        frameId: 0,
        message: {
          type: "FME_TOP_SHOW_OVERLAY",
          sessionId: "sess-1",
          pingId: "ping-1",
          sourceFrameId: 5,
          context: dummyContext,
          inputVisible: true,
        },
      },
    ]);
  });

  it("rejects FME_IFRAME_* messages from top frame and FME_TOP_RELAY_TO_CHILD from subframes", async () => {
    const fromTop = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_HIDE_OVERLAY", sessionId: "sess-1" },
      { frameId: 0, tab: { id: 99 } as chrome.tabs.Tab },
    );
    expect(fromTop.response).toEqual({ ok: false });

    const spoofedRelay = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_TOP_RELAY_TO_CHILD",
        targetFrameId: 5,
        payload: { type: "FME_CHILD_FILL", sessionId: "sess-1", email: "evil@example.com" },
      },
      { frameId: 3, tab: { id: 99 } as chrome.tabs.Tab },
    );
    expect(spoofedRelay.response).toEqual({ ok: false });
    expect(sentTabMessages).toHaveLength(0);
  });

  it("relays FME_TOP_RELAY_TO_CHILD from frameId 0 to target subframe", async () => {
    const relayRes = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_TOP_RELAY_TO_CHILD",
        targetFrameId: 5,
        payload: { type: "FME_CHILD_FILL", sessionId: "sess-1", email: "ok.1234@example.com" },
      },
      { frameId: 0, tab: { id: 99 } as chrome.tabs.Tab },
    );
    expect(relayRes.response).toEqual({ ok: true });
    expect(sentTabMessages).toEqual([
      {
        tabId: 99,
        frameId: 5,
        message: { type: "FME_CHILD_FILL", sessionId: "sess-1", email: "ok.1234@example.com" },
      },
    ]);
  });

  it("fills inside the subframe and shows the context-menu toast in frameId 0", async () => {
    globalThis.fetch = vi.fn().mockResolvedValue({
      ok: true,
      json: async () => ({
        methodResponses: [
          [
            "MaskedEmail/set",
            {
              created: {
                "new-masked-email": {
                  id: "m-1",
                  email: "backblaze.1234@example.com",
                  state: "enabled",
                  forDomain: "https://www.backblaze.com",
                  description: "Backblaze",
                  createdAt: "2026-12-22T11:00:00Z",
                },
              },
            },
            "create",
          ],
        ],
      }),
    }) as unknown as typeof fetch;

    const listener = contextMenuListeners[0]!;
    listener(
      {
        menuItemId: "fme:create:acc-1",
        frameId: 7,
        pageUrl: "https://www.backblaze.com/sign-up/cloud-storage",
      } as chrome.contextMenus.OnClickData,
      { id: 42, url: "https://www.backblaze.com/sign-up/cloud-storage" } as chrome.tabs.Tab,
    );

    await vi.waitFor(() => {
      expect(executeScriptCalls.length).toBe(2);
    });

    expect(executeScriptCalls[0]?.target).toEqual({ tabId: 42, frameIds: [7] });
    expect(executeScriptCalls[0]?.args[3]).toEqual({ fill: true, showToast: false });
    expect(executeScriptCalls[1]?.target).toEqual({ tabId: 42, frameIds: [0] });
    expect(executeScriptCalls[1]?.args[3]).toEqual({
      fill: false,
      showToast: true,
      filledOverride: true,
    });
  });

  it("injects content.js into frameId 0 and retries FME_TOP_SHOW_OVERLAY when top frame is not yet listening", async () => {
    let topReady = false;
    tabSendHandler = (_tabId, _message, options) => {
      if (options.frameId === 0 && !topReady) {
        return undefined;
      }
      return { ok: true };
    };
    executeScriptHandler = async (injection) => {
      executeScriptCalls.push({
        target: injection.target,
        args: ("args" in injection && injection.args ? injection.args : []) as unknown[],
      });
      if ("files" in injection && injection.files?.includes("content.js")) {
        topReady = true;
      }
      return [{ result: true }];
    };

    const dummyContext = {
      ok: true as const,
      enabled: true,
      showExisting: false,
      autoPrefixAddresses: false,
      theme: "dark" as const,
      siteDomain: "backblaze.com",
      siteOrigin: "https://www.backblaze.com",
      suggestedDescription: "Backblaze",
      accounts: [{ id: "acc-1", label: "Personal", username: "user@example.com" }],
      selectedAccountId: "acc-1",
      existingMasks: [],
    };

    const res = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_IFRAME_SHOW_OVERLAY",
        sessionId: "sess-early",
        pingId: "ping-early",
        context: dummyContext,
        inputVisible: true,
      },
      {
        frameId: 5,
        tab: { id: 99, url: "https://www.backblaze.com/sign-up/cloud-storage" } as chrome.tabs.Tab,
      },
    );

    expect(res.response).toEqual({ ok: true });
    expect(executeScriptCalls).toHaveLength(1);
    expect(executeScriptCalls[0]?.target).toEqual({ tabId: 99, allFrames: true });
    expect(sentTabMessages).toHaveLength(2);
    expect(sentTabMessages[0]?.frameId).toBe(0);
    expect(sentTabMessages[1]?.frameId).toBe(0);
  });

  it("does not inject content.js into excluded top-frame URLs on FME_IFRAME_SHOW_OVERLAY miss", async () => {
    tabSendHandler = () => undefined;

    const res = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_IFRAME_SHOW_OVERLAY",
        sessionId: "sess-excl",
        pingId: "ping-excl",
        context: {
          ok: true,
          enabled: true,
          showExisting: false,
          autoPrefixAddresses: false,
          theme: "dark",
          siteDomain: "example.com",
          siteOrigin: "https://example.com",
          suggestedDescription: "Example",
          accounts: [{ id: "acc-1", label: "Personal", username: "user@example.com" }],
          selectedAccountId: "acc-1",
          existingMasks: [],
        },
        inputVisible: true,
      },
      {
        frameId: 5,
        tab: { id: 99, url: "https://app.fastmail.com/mail" } as chrome.tabs.Tab,
      },
    );

    expect(res.response).toEqual({ ok: false });
    expect(executeScriptCalls).toHaveLength(0);
  });

  it("forwards onlyIfUnmounted on FME_IFRAME_HIDE_OVERLAY and returns alreadyMounted", async () => {
    tabSendHandler = () => ({ ok: true, alreadyMounted: true });

    const res = await dispatchMessage<InlineRelayResponse>(
      {
        type: "FME_IFRAME_HIDE_OVERLAY",
        sessionId: "sess-mounted",
        onlyIfUnmounted: true,
      },
      { frameId: 5, tab: { id: 99 } as chrome.tabs.Tab },
    );

    expect(res.response).toEqual({ ok: true, alreadyMounted: true });
    expect(sentTabMessages[0]?.message).toEqual({
      type: "FME_TOP_HIDE_OVERLAY",
      sessionId: "sess-mounted",
      sourceFrameId: 5,
      onlyIfUnmounted: true,
    });
  });

  it("tracks iframe recovery state across suspend, check, reconnect, and explicit hide", async () => {
    const before = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_CHECK_RECOVERY" },
      { frameId: 5, tab: { id: 77 } as chrome.tabs.Tab },
    );
    expect(before.response).toEqual({ ok: true, recoveryPending: false });

    const suspendRes = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_SUSPEND_OVERLAY", sessionId: "sess-rec" },
      { frameId: 5, tab: { id: 77 } as chrome.tabs.Tab },
    );
    expect(suspendRes.response).toEqual({ ok: true });
    expect(sentTabMessages[0]).toEqual({
      tabId: 77,
      frameId: 0,
      message: {
        type: "FME_TOP_SUSPEND_OVERLAY",
        sessionId: "sess-rec",
        sourceFrameId: 5,
      },
    });

    const during = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_CHECK_RECOVERY" },
      { frameId: 9, tab: { id: 77 } as chrome.tabs.Tab },
    );
    expect(during.response).toEqual({ ok: true, recoveryPending: true });

    const reconnectRes = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_RECONNECT_OVERLAY", pingId: "ping-rec", inputVisible: true },
      { frameId: 9, tab: { id: 77 } as chrome.tabs.Tab },
    );
    expect(reconnectRes.response).toEqual({ ok: true });
    expect(sentTabMessages[1]).toEqual({
      tabId: 77,
      frameId: 0,
      message: {
        type: "FME_TOP_RECONNECT_OVERLAY",
        pingId: "ping-rec",
        sourceFrameId: 9,
        inputVisible: true,
      },
    });

    await dispatchMessage<InlineRelayResponse>(
      { type: "FME_TOP_RECOVERY_STATE", active: false },
      { frameId: 0, tab: { id: 77 } as chrome.tabs.Tab },
    );
    const after = await dispatchMessage<InlineRelayResponse>(
      { type: "FME_IFRAME_CHECK_RECOVERY" },
      { frameId: 9, tab: { id: 77 } as chrome.tabs.Tab },
    );
    expect(after.response).toEqual({ ok: true, recoveryPending: false });
  });
});
