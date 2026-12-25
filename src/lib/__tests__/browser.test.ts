import { afterEach, describe, expect, it, vi } from "vitest";
import {
  closeFirefoxSidebarSync,
  getBrowserTarget,
  getExecuteActionShortcut,
  getSidebarAction,
  getSyncAccountProvider,
  getSyncBrandName,
  isFirefox,
  openActionPopupSync,
  openFirefoxSidebarSync,
  openShortcutSettings,
  subscribeCommandShortcutChanges,
  supportsInlineShortcutRecording,
  supportsLocalFaviconEndpoint,
  toggleFirefoxSidebarSync,
  updateExecuteActionShortcut,
} from "../browser";

function stubFirefoxGlobals(overrides?: {
  sidebarAction?: {
    open?: ReturnType<typeof vi.fn>;
    close?: ReturnType<typeof vi.fn>;
    toggle?: ReturnType<typeof vi.fn>;
  };
  action?: {
    openPopup?: ReturnType<typeof vi.fn>;
  };
  commands?: {
    getAll?: ReturnType<typeof vi.fn>;
    update?: ReturnType<typeof vi.fn>;
    reset?: ReturnType<typeof vi.fn>;
    openShortcutSettings?: ReturnType<typeof vi.fn>;
    onChanged?: {
      addListener: ReturnType<typeof vi.fn>;
      removeListener: ReturnType<typeof vi.fn>;
    };
  };
  chrome?: Record<string, unknown>;
}) {
  const sidebarAction = {
    open: overrides?.sidebarAction?.open ?? vi.fn(async () => {}),
    close: overrides?.sidebarAction?.close ?? vi.fn(async () => {}),
    toggle: overrides?.sidebarAction?.toggle ?? vi.fn(async () => {}),
  };

  vi.stubGlobal("browser", {
    sidebarAction,
    action: overrides?.action,
    commands: overrides?.commands,
  });
  vi.stubGlobal("chrome", overrides?.chrome ?? {});

  return { sidebarAction };
}

describe("browser compatibility helpers", () => {
  afterEach(() => {
    vi.unstubAllGlobals();
    vi.restoreAllMocks();
  });

  it("detects Chrome by default when Firefox sidebarAction is absent", () => {
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", { sidePanel: { open: vi.fn() } });

    expect(getBrowserTarget()).toBe("chrome");
    expect(isFirefox()).toBe(false);
    expect(supportsLocalFaviconEndpoint()).toBe(true);
    expect(getSyncBrandName()).toBe("Chrome Sync");
    expect(getSyncAccountProvider()).toBe("Google");
    expect(getSidebarAction()).toBeUndefined();
  });

  it("detects Firefox when browser.sidebarAction is present without chrome.sidePanel", () => {
    const { sidebarAction } = stubFirefoxGlobals();

    expect(getBrowserTarget()).toBe("firefox");
    expect(isFirefox()).toBe(true);
    expect(supportsLocalFaviconEndpoint()).toBe(false);
    expect(getSyncBrandName()).toBe("Firefox Sync");
    expect(getSyncAccountProvider()).toBe("Mozilla");
    expect(getSidebarAction()).toBe(sidebarAction);
  });

  it("prefers the build-time __BROWSER_TARGET__ constant when defined", () => {
    vi.stubGlobal("__BROWSER_TARGET__", "firefox");
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", { sidePanel: { open: vi.fn() } });

    expect(getBrowserTarget()).toBe("firefox");
    expect(isFirefox()).toBe(true);
    expect(getSyncBrandName()).toBe("Firefox Sync");
    expect(getSyncAccountProvider()).toBe("Mozilla");

    vi.stubGlobal("__BROWSER_TARGET__", "chrome");
    stubFirefoxGlobals();

    expect(getBrowserTarget()).toBe("chrome");
    expect(isFirefox()).toBe(false);
    expect(getSyncBrandName()).toBe("Chrome Sync");
    expect(getSyncAccountProvider()).toBe("Google");
  });

  it("passes { windowId } to chrome.action.openPopup on Chrome", async () => {
    const openPopup = vi.fn(async () => {});
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", {
      sidePanel: { open: vi.fn() },
      action: { openPopup },
    });

    await openActionPopupSync(42);
    expect(openPopup).toHaveBeenCalledTimes(1);
    expect(openPopup).toHaveBeenCalledWith({ windowId: 42 });

    await openActionPopupSync();
    expect(openPopup).toHaveBeenCalledTimes(2);
    expect(openPopup).toHaveBeenLastCalledWith();
  });

  it("omits { windowId } when invoking openPopup on Firefox", async () => {
    const ffOpenPopup = vi.fn(async () => {});
    stubFirefoxGlobals({
      action: { openPopup: ffOpenPopup },
    });

    await openActionPopupSync(99);
    expect(ffOpenPopup).toHaveBeenCalledTimes(1);
    expect(ffOpenPopup).toHaveBeenCalledWith();
  });

  it("falls back to chrome.action.openPopup() without arguments on Firefox when browser.action.openPopup is absent", async () => {
    const chromeOpenPopup = vi.fn(async () => {});
    stubFirefoxGlobals({
      chrome: {
        action: { openPopup: chromeOpenPopup },
      },
    });

    await openActionPopupSync(7);
    expect(chromeOpenPopup).toHaveBeenCalledTimes(1);
    expect(chromeOpenPopup).toHaveBeenCalledWith();
  });

  it("uses browser.commands.openShortcutSettings on Firefox", async () => {
    const openSettings = vi.fn(async () => {});
    const tabsCreate = vi.fn(async () => ({}));
    stubFirefoxGlobals({
      commands: { openShortcutSettings: openSettings },
      chrome: { tabs: { create: tabsCreate } },
    });

    await expect(openShortcutSettings()).resolves.toBe(true);
    expect(openSettings).toHaveBeenCalledTimes(1);
    expect(tabsCreate).not.toHaveBeenCalled();
  });

  it("opens chrome://extensions/shortcuts via chrome.tabs.create on Chrome", async () => {
    const tabsCreate = vi.fn(async () => ({}));
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", {
      sidePanel: { open: vi.fn() },
      tabs: { create: tabsCreate },
    });

    await expect(openShortcutSettings()).resolves.toBe(true);
    expect(tabsCreate).toHaveBeenCalledWith({ url: "chrome://extensions/shortcuts" });
  });

  it("detects inline shortcut recording support via commands.update", () => {
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", {
      commands: { getAll: vi.fn(async () => []) },
    });
    expect(supportsInlineShortcutRecording()).toBe(false);

    stubFirefoxGlobals({
      commands: { update: vi.fn(async () => {}) },
    });
    expect(supportsInlineShortcutRecording()).toBe(true);
  });

  it("reads, updates, clears, and subscribes to _execute_action shortcut changes", async () => {
    let currentShortcut = "Command+Shift+M";
    const listeners = new Set<(info: { name: string }) => void>();
    const update = vi.fn(async (details: { name: string; shortcut?: string }) => {
      currentShortcut = details.shortcut ?? "";
      for (const listener of listeners) {
        listener({ name: details.name });
      }
    });
    const reset = vi.fn(async () => {
      currentShortcut = "";
    });
    const getAll = vi.fn(async () => [{ name: "_execute_action", shortcut: currentShortcut }]);
    const addListener = vi.fn((fn: (info: { name: string }) => void) => listeners.add(fn));
    const removeListener = vi.fn((fn: (info: { name: string }) => void) => listeners.delete(fn));

    stubFirefoxGlobals({
      commands: {
        getAll,
        update,
        reset,
        onChanged: { addListener, removeListener },
      },
    });

    const onChanged = vi.fn();
    const unsubscribe = subscribeCommandShortcutChanges(onChanged);

    await expect(getExecuteActionShortcut()).resolves.toBe("Command+Shift+M");
    await updateExecuteActionShortcut("Alt+Shift+K");
    expect(update).toHaveBeenCalledWith({ name: "_execute_action", shortcut: "Alt+Shift+K" });
    expect(onChanged).toHaveBeenCalledTimes(1);
    await expect(getExecuteActionShortcut()).resolves.toBe("Alt+Shift+K");

    // Fallback to reset when clearing with empty string rejects
    update.mockRejectedValueOnce(new Error("empty shortcut unsupported"));
    await updateExecuteActionShortcut("");
    expect(reset).toHaveBeenCalledWith("_execute_action");
    await expect(getExecuteActionShortcut()).resolves.toBe("");

    unsubscribe();
    expect(removeListener).toHaveBeenCalledTimes(1);
  });

  it("invokes open, close, and toggle synchronously on Firefox sidebarAction", async () => {
    const open = vi.fn(async () => {});
    const close = vi.fn(async () => {});
    const toggle = vi.fn(async () => {});
    stubFirefoxGlobals({
      sidebarAction: { open, close, toggle },
    });

    await openFirefoxSidebarSync();
    await closeFirefoxSidebarSync();
    await toggleFirefoxSidebarSync();

    expect(open).toHaveBeenCalledTimes(1);
    expect(close).toHaveBeenCalledTimes(1);
    expect(toggle).toHaveBeenCalledTimes(1);
  });

  it("returns null from Firefox sidebar helpers when sidebarAction is unavailable", () => {
    vi.stubGlobal("browser", undefined);
    vi.stubGlobal("chrome", { sidePanel: { open: vi.fn() } });

    expect(openFirefoxSidebarSync()).toBeNull();
    expect(closeFirefoxSidebarSync()).toBeNull();
    expect(toggleFirefoxSidebarSync()).toBeNull();
  });
});
