export type BrowserTarget = "chrome" | "firefox";

const CHROME_SHORTCUTS_URL = "chrome://extensions/shortcuts";

function getFirefoxBrowser(): typeof browser {
  return typeof browser !== "undefined" ? browser : undefined;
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
 * Opens the browser's extension keyboard shortcut manager.
 * - Firefox 137+: `browser.commands.openShortcutSettings()`
 * - Chrome: opens `chrome://extensions/shortcuts` in a new tab.
 */
export function openShortcutSettings(): Promise<boolean> {
  const ffCommands = getFirefoxBrowser()?.commands;
  if (typeof ffCommands?.openShortcutSettings === "function") {
    return ffCommands
      .openShortcutSettings()
      .then(() => true)
      .catch(() => false);
  }

  if (
    typeof chrome !== "undefined" &&
    typeof (chrome.commands as { openShortcutSettings?: () => Promise<void> } | undefined)
      ?.openShortcutSettings === "function"
  ) {
    return (
      chrome.commands as unknown as { openShortcutSettings: () => Promise<void> }
    )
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
