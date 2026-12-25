/// <reference types="vite/client" />

interface FirefoxSidebarActionApi {
  open: () => Promise<void>;
  close: () => Promise<void>;
  toggle: () => Promise<void>;
  isOpen?: (details: { windowId?: number }) => Promise<boolean>;
}

interface FirefoxCommandChangeInfo {
  name: string;
  oldShortcut?: string;
  newShortcut?: string;
}

interface FirefoxCommandsApi {
  getAll: () => Promise<chrome.commands.Command[]>;
  update?: (details: { name: string; description?: string; shortcut?: string }) => Promise<void>;
  reset?: (name: string) => Promise<void>;
  openShortcutSettings?: () => Promise<void>;
  onChanged?: {
    addListener: (listener: (changeInfo: FirefoxCommandChangeInfo) => void) => void;
    removeListener: (listener: (changeInfo: FirefoxCommandChangeInfo) => void) => void;
  };
}

interface FirefoxActionApi {
  setPopup: (details: chrome.action.PopupDetails) => Promise<void>;
  openPopup?: () => Promise<void>;
  onClicked?: chrome.action.ActionClickedEvent;
}

interface FirefoxBrowserNamespace {
  sidebarAction?: FirefoxSidebarActionApi;
  commands?: FirefoxCommandsApi;
  action?: FirefoxActionApi;
}

declare global {
  const __BROWSER_TARGET__: "chrome" | "firefox";
  const browser: FirefoxBrowserNamespace | undefined;
}

export {};
