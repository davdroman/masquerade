export type BrowserTarget = "chrome" | "firefox";

const CHROME_SHORTCUTS_URL = "chrome://extensions/shortcuts";
export const EXECUTE_ACTION_COMMAND = "_execute_action";

type ExtendedCommandsApi = {
  getAll?: () => Promise<chrome.commands.Command[]>;
  update?: (details: { name: string; description?: string; shortcut?: string }) => Promise<void>;
  reset?: (name: string) => Promise<void>;
  openShortcutSettings?: () => Promise<void>;
  onChanged?: {
    addListener: (listener: (changeInfo: { name: string }) => void) => void;
    removeListener: (listener: (changeInfo: { name: string }) => void) => void;
  };
};

function getFirefoxBrowser(): typeof browser {
  return typeof browser !== "undefined" ? browser : undefined;
}

function getCommandsApi(): ExtendedCommandsApi | undefined {
  const ffCommands = getFirefoxBrowser()?.commands;
  if (ffCommands) {
    return ffCommands;
  }
  if (typeof chrome !== "undefined" && chrome.commands) {
    return chrome.commands as unknown as ExtendedCommandsApi;
  }
  return undefined;
}

/**
 * Returns the browser target this build is running on.
 * Prefers the build-time `__BROWSER_TARGET__` constant when defined by Vite,
 * and falls back to runtime feature detection for Vitest / unbundled environments.
 */
export function getBrowserTarget(): BrowserTarget {
  if (typeof __BROWSER_TARGET__ !== "undefined") {
    return __BROWSER_TARGET__;
  }
  const ff = getFirefoxBrowser();
  if (ff?.sidebarAction && (typeof chrome === "undefined" || !chrome.sidePanel)) {
    return "firefox";
  }
  return "chrome";
}

export function isFirefox(): boolean {
  return getBrowserTarget() === "firefox";
}

export function supportsLocalFaviconEndpoint(): boolean {
  return !isFirefox();
}

export function getSyncBrandName(): string {
  return isFirefox() ? "Firefox Sync" : "Chrome Sync";
}

export function getSyncAccountProvider(): string {
  return isFirefox() ? "Mozilla" : "Google";
}

export function getSidebarAction() {
  return getFirefoxBrowser()?.sidebarAction;
}

/**
 * Chrome-only Side Panel API helpers.
 * Guarded with `__BROWSER_TARGET__ === "firefox"` so Vite dead-code-eliminates
 * `chrome.sidePanel` references from Firefox bundles (eliminating AMO linter warnings).
 */
export function hasChromeSidePanel(): boolean {
  if (typeof __BROWSER_TARGET__ !== "undefined" && __BROWSER_TARGET__ === "firefox") {
    return false;
  }
  return typeof chrome !== "undefined" && Boolean(chrome.sidePanel?.setPanelBehavior);
}

export function setChromeSidePanelBehavior(openPanelOnActionClick: boolean): Promise<void> {
  if (typeof __BROWSER_TARGET__ !== "undefined" && __BROWSER_TARGET__ === "firefox") {
    return Promise.resolve();
  }
  if (typeof chrome !== "undefined" && chrome.sidePanel?.setPanelBehavior) {
    return chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick });
  }
  return Promise.resolve();
}

export function openChromeSidePanelSync(windowId: number): Promise<void> | null {
  if (typeof __BROWSER_TARGET__ !== "undefined" && __BROWSER_TARGET__ === "firefox") {
    return null;
  }
  if (typeof chrome !== "undefined" && chrome.sidePanel?.open) {
    try {
      return chrome.sidePanel.open({ windowId });
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Synchronously opens the Firefox sidebar without introducing an async tick
 * (preserves transient user activation required by Firefox).
 */
export function openFirefoxSidebarSync(): Promise<void> | null {
  const sidebarAction = getSidebarAction();
  if (!sidebarAction?.open) return null;
  try {
    return sidebarAction.open();
  } catch {
    return null;
  }
}

/**
 * Synchronously closes the Firefox sidebar (preserves transient user activation).
 */
export function closeFirefoxSidebarSync(): Promise<void> | null {
  const sidebarAction = getSidebarAction();
  if (!sidebarAction?.close) return null;
  try {
    return sidebarAction.close();
  } catch {
    return null;
  }
}

/**
 * Synchronously toggles the Firefox sidebar (preserves transient user activation).
 */
export function toggleFirefoxSidebarSync(): Promise<void> | null {
  const sidebarAction = getSidebarAction();
  if (!sidebarAction?.toggle) return null;
  try {
    return sidebarAction.toggle();
  } catch {
    return null;
  }
}

/**
 * Synchronously invokes `action.openPopup` using the browser-appropriate signature.
 * Firefox's `browser.action.openPopup()` rejects or throws on a `{ windowId }` argument.
 */
export function openActionPopupSync(windowId?: number): Promise<void> | null {
  if (isFirefox()) {
    const ffAction = getFirefoxBrowser()?.action;
    if (typeof ffAction?.openPopup === "function") {
      try {
        return ffAction.openPopup();
      } catch {
        return null;
      }
    }
    if (typeof chrome !== "undefined" && typeof chrome.action?.openPopup === "function") {
      try {
        return (chrome.action.openPopup as () => Promise<void>)();
      } catch {
        return null;
      }
    }
    return null;
  }

  if (typeof chrome !== "undefined" && typeof chrome.action?.openPopup === "function") {
    try {
      return windowId !== undefined
        ? chrome.action.openPopup({ windowId })
        : chrome.action.openPopup();
    } catch {
      return null;
    }
  }
  return null;
}

/**
 * Returns true when the browser supports programmatic command shortcut updates
 * (`commands.update`), which allows inline shortcut recording (Firefox 60+ and Ladybird).
 */
export function supportsInlineShortcutRecording(): boolean {
  return typeof getCommandsApi()?.update === "function";
}

/**
 * Reads the currently assigned shortcut for `_execute_action`, if any.
 */
export async function getExecuteActionShortcut(): Promise<string> {
  const commandsApi = getCommandsApi();
  if (typeof commandsApi?.getAll !== "function") {
    return "";
  }
  try {
    const commands = await commandsApi.getAll();
    const executeAction = commands.find((cmd) => cmd.name === EXECUTE_ACTION_COMMAND);
    return executeAction?.shortcut?.trim() ?? "";
  } catch {
    return "";
  }
}

/**
 * Updates (or clears when `shortcut` is `""`) the `_execute_action` keyboard shortcut
 * via `commands.update` (falling back to `commands.reset` when clearing if needed).
 */
export async function updateExecuteActionShortcut(shortcut: string): Promise<void> {
  const commandsApi = getCommandsApi();
  const trimmed = shortcut.trim();
  if (typeof commandsApi?.update !== "function") {
    if (!trimmed && typeof commandsApi?.reset === "function") {
      await commandsApi.reset(EXECUTE_ACTION_COMMAND);
      return;
    }
    throw new Error("Shortcut updates are not supported in this browser.");
  }

  try {
    await commandsApi.update({ name: EXECUTE_ACTION_COMMAND, shortcut: trimmed });
  } catch (error) {
    if (!trimmed && typeof commandsApi.reset === "function") {
      await commandsApi.reset(EXECUTE_ACTION_COMMAND);
      return;
    }
    throw error;
  }
}

/**
 * Subscribes to external command shortcut changes (`commands.onChanged`) when available.
 */
export function subscribeCommandShortcutChanges(listener: () => void): () => void {
  const onChanged = getCommandsApi()?.onChanged;
  if (!onChanged) {
    return () => {};
  }
  const handleChange = (changeInfo: { name: string }) => {
    if (changeInfo?.name === EXECUTE_ACTION_COMMAND) {
      listener();
    }
  };
  onChanged.addListener(handleChange);
  return () => {
    onChanged.removeListener(handleChange);
  };
}

/**
 * Opens the browser's extension keyboard shortcut manager.
 * - Firefox 137+: `browser.commands.openShortcutSettings()`
 * - Chrome: opens `chrome://extensions/shortcuts` in a new tab.
 */
export function openShortcutSettings(): Promise<boolean> {
  const commandsApi = getCommandsApi();
  if (typeof commandsApi?.openShortcutSettings === "function") {
    return commandsApi
      .openShortcutSettings()
      .then(() => true)
      .catch(() => false);
  }

  if (!isFirefox() && typeof chrome !== "undefined" && typeof chrome.tabs?.create === "function") {
    return chrome.tabs
      .create({ url: CHROME_SHORTCUTS_URL })
      .then(() => true)
      .catch(() => false);
  }

  return Promise.resolve(false);
}
