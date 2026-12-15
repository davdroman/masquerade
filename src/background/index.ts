import { extractTabSiteInfo } from "../lib/domain";
import { createMaskedEmail } from "../lib/fastmail";
import { suggestDescriptionForDomain } from "../lib/serviceDomains";
import { loadStorage, onAccountsChanged, onSettingsChanged } from "../lib/storage";
import type { DisplayMode, FastmailAccount } from "../lib/types";
import {
  MENU_CONFIGURE_ID,
  buildContextMenuEntries,
  parseCreateAccountId,
} from "./contextMenu";

let menuSyncChain: Promise<void> = Promise.resolve();

function removeAllMenus(): Promise<void> {
  return new Promise((resolve) => {
    chrome.contextMenus.removeAll(() => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

function createMenu(entry: chrome.contextMenus.CreateProperties): Promise<void> {
  return new Promise((resolve) => {
    chrome.contextMenus.create(entry, () => {
      void chrome.runtime.lastError;
      resolve();
    });
  });
}

function syncContextMenus(accounts: FastmailAccount[]): Promise<void> {
  menuSyncChain = menuSyncChain
    .then(async () => {
      await removeAllMenus();
      const entries = buildContextMenuEntries(accounts);
      for (const entry of entries) {
        await createMenu(entry);
      }
    })
    .catch((error) => {
      console.error("[fastmail-masked-email] Failed to sync context menus:", error);
    });
  return menuSyncChain;
}

async function applyDisplayMode(displayMode: DisplayMode): Promise<void> {
  try {
    if (displayMode === "sidepanel" && chrome.sidePanel?.setPanelBehavior) {
      await chrome.action.setPopup({ popup: "" });
      await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
    } else {
      if (chrome.sidePanel?.setPanelBehavior) {
        await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
      }
      await chrome.action.setPopup({ popup: "popup.html" });
    }
  } catch (error) {
    console.error("[fastmail-masked-email] Failed to apply display mode:", error);
  }
}

async function syncFromStorage(): Promise<void> {
  const { accounts, settings } = await loadStorage();
  await Promise.all([syncContextMenus(accounts), applyDisplayMode(settings.displayMode)]);
}

/**
 * Injected into the active frame on context-menu click.
 * Must remain completely self-contained (no outer closures).
 */
function injectEmailAndToast(
  email: string | null,
  accountLabel: string | null,
  errorMessage: string | null,
): void {
  const TOAST_HOST_ID = "fme-extension-toast-host";

  const showToast = (title: string, detail: string, isError: boolean, copyValue?: string) => {
    document.getElementById(TOAST_HOST_ID)?.remove();

    const host = document.createElement("div");
    host.id = TOAST_HOST_ID;
    host.style.cssText =
      "position:fixed;bottom:16px;right:16px;z-index:2147483647;pointer-events:auto;";

    const shadow = host.attachShadow({ mode: "closed" });
    const style = document.createElement("style");
    style.textContent = `
      .toast {
        font-family: system-ui, "Segoe UI", "Noto Sans", -apple-system, Roboto, sans-serif;
        font-size: 13px;
        line-height: 1.45;
        background: ${isError ? "#3b1017" : "#1b1e20"};
        color: #d6d8da;
        border: 1px solid ${isError ? "#8b2535" : "#373c41"};
        border-left: 3px solid ${isError ? "#dc818f" : "#5bb351"};
        border-radius: 6px;
        padding: 10px 14px;
        box-shadow: 0 3px 12px rgba(0, 0, 0, 0.7);
        max-width: 340px;
        display: flex;
        flex-direction: column;
        gap: 6px;
      }
      .row {
        display: flex;
        align-items: center;
        justify-content: space-between;
        gap: 10px;
      }
      .actions {
        display: inline-flex;
        align-items: center;
        gap: 4px;
        flex-shrink: 0;
      }
      .title {
        font-weight: 600;
        color: ${isError ? "#e39aa5" : "#69b3e7"};
      }
      .detail {
        font-family: ui-monospace, SFMono-Regular, Menlo, monospace;
        font-size: 12px;
        word-break: break-all;
        color: #ffffff;
      }
      button {
        border: 1px solid #47515a;
        background: hsla(210, 5%, 92%, 0.1);
        color: #d6d8da;
        border-radius: 6px;
        padding: 3px 9px;
        font-size: 11.5px;
        font-weight: 500;
        cursor: pointer;
        flex-shrink: 0;
        display: inline-flex;
        align-items: center;
        justify-content: center;
      }
      button:hover {
        background: hsla(210, 5%, 92%, 0.16);
        border-color: #69b3e7;
        color: #ffffff;
      }
      button:focus-visible {
        outline: 2px solid #69b3e7;
        outline-offset: 2px;
      }
      .dismiss-btn {
        border-color: transparent;
        background: transparent;
        color: #999ea3;
        width: 24px;
        height: 24px;
        padding: 0;
        font-size: 15px;
        line-height: 1;
      }
      .dismiss-btn:hover {
        border-color: transparent;
        background: hsla(210, 5%, 92%, 0.14);
        color: #ffffff;
      }
    `;

    const box = document.createElement("div");
    box.className = "toast";
    box.setAttribute("role", isError ? "alert" : "status");
    box.setAttribute("aria-live", isError ? "assertive" : "polite");

    const topRow = document.createElement("div");
    topRow.className = "row";

    const titleEl = document.createElement("span");
    titleEl.className = "title";
    titleEl.textContent = title;
    topRow.appendChild(titleEl);

    const actions = document.createElement("div");
    actions.className = "actions";

    if (copyValue) {
      const copyBtn = document.createElement("button");
      copyBtn.type = "button";
      copyBtn.textContent = "Copy";
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(copyValue).then(
          () => {
            copyBtn.textContent = "Copied";
          },
          () => {
            copyBtn.textContent = "Failed";
          },
        );
      });
      actions.appendChild(copyBtn);
    }

    const durationMs = isError ? 7000 : 4500;
    let remainingMs = durationMs;
    let startedAt = Date.now();
    let timerId: number | null = null;
    let isHovered = false;
    let isFocused = false;

    const clearTimer = () => {
      if (timerId !== null) {
        window.clearTimeout(timerId);
        timerId = null;
      }
    };

    const dismiss = () => {
      clearTimer();
      host.remove();
    };

    const startTimer = () => {
      if (isHovered || isFocused || timerId !== null) return;
      startedAt = Date.now();
      timerId = window.setTimeout(dismiss, Math.max(remainingMs, 500));
    };

    const pauseTimer = () => {
      if (timerId !== null) {
        remainingMs = Math.max(0, remainingMs - (Date.now() - startedAt));
        clearTimer();
      }
    };

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "dismiss-btn";
    dismissBtn.setAttribute("aria-label", "Dismiss");
    dismissBtn.title = "Dismiss";
    dismissBtn.textContent = "×";
    dismissBtn.addEventListener("click", dismiss);
    actions.appendChild(dismissBtn);

    topRow.appendChild(actions);

    const detailEl = document.createElement("div");
    detailEl.className = "detail";
    detailEl.textContent = detail;

    box.appendChild(topRow);
    box.appendChild(detailEl);
    shadow.appendChild(style);
    shadow.appendChild(box);
    document.documentElement.appendChild(host);

    box.addEventListener("mouseenter", () => {
      isHovered = true;
      pauseTimer();
    });
    box.addEventListener("mouseleave", () => {
      isHovered = false;
      startTimer();
    });
    box.addEventListener("focusin", () => {
      isFocused = true;
      pauseTimer();
    });
    box.addEventListener("focusout", (event) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && box.contains(nextTarget)) return;
      isFocused = false;
      startTimer();
    });

    startTimer();
  };

  if (errorMessage || !email) {
    showToast("Fastmail Masked Email", errorMessage || "Failed to create masked email.", true);
    return;
  }

  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }

  let filled = false;
  if (active instanceof HTMLInputElement || active instanceof HTMLTextAreaElement) {
    const prototype =
      active instanceof HTMLInputElement
        ? HTMLInputElement.prototype
        : HTMLTextAreaElement.prototype;
    const nativeSetter = Object.getOwnPropertyDescriptor(prototype, "value")?.set;
    if (nativeSetter) {
      nativeSetter.call(active, email);
    } else {
      active.value = email;
    }
    active.dispatchEvent(new Event("input", { bubbles: true }));
    active.dispatchEvent(new Event("change", { bubbles: true }));
    filled = true;
  } else if (active instanceof HTMLElement && active.isContentEditable) {
    active.focus();
    const inserted = document.execCommand("insertText", false, email);
    if (!inserted) {
      active.textContent = email;
    }
    active.dispatchEvent(new Event("input", { bubbles: true }));
    filled = true;
  }

  void navigator.clipboard?.writeText(email).catch(() => {});

  const prefix = filled ? "Masked email filled" : "Masked email created";
  const labelSuffix = accountLabel ? ` (${accountLabel})` : "";
  showToast(`${prefix}${labelSuffix}`, email, false, email);
}

async function runInject(
  tabId: number,
  frameId: number | undefined,
  args: [string | null, string | null, string | null],
): Promise<void> {
  const target: chrome.scripting.InjectionTarget =
    frameId !== undefined ? { tabId, frameIds: [frameId] } : { tabId };

  await chrome.scripting.executeScript({
    target,
    func: injectEmailAndToast,
    args,
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void syncFromStorage();
});

chrome.runtime.onStartup.addListener(() => {
  void syncFromStorage();
});

onAccountsChanged((accounts) => {
  void syncContextMenus(accounts);
});

onSettingsChanged((settings) => {
  void applyDisplayMode(settings.displayMode);
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const tabId = tab?.id;
  if (tabId === undefined) return;

  if (info.menuItemId === MENU_CONFIGURE_ID) {
    const windowId = tab?.windowId;
    void (async () => {
      const { settings } = await loadStorage();
      if (settings.displayMode === "sidepanel" && chrome.sidePanel?.open && windowId !== undefined) {
        try {
          await chrome.sidePanel.open({ windowId });
          return;
        } catch {
          // Fall through to popup/toast fallback.
        }
      }
      if (typeof chrome.action?.openPopup === "function") {
        try {
          await chrome.action.openPopup();
          return;
        } catch {
          // Fall through to toast.
        }
      }
      await runInject(tabId, info.frameId, [
        null,
        null,
        "Click the Fastmail Masked Email toolbar icon to add your Fastmail API token.",
      ]);
    })();
    return;
  }

  const accountId = parseCreateAccountId(info.menuItemId);
  if (!accountId) return;

  const pageUrl = info.pageUrl || tab?.url;

  void (async () => {
    try {
      const { accounts } = await loadStorage();
      const account = accounts.find((a) => a.id === accountId);
      if (!account) {
        await runInject(tabId, info.frameId, [
          null,
          null,
          "Selected Fastmail account was not found. Re-open the extension to check your accounts.",
        ]);
        return;
      }

      const site = extractTabSiteInfo(pageUrl);
      const created = await createMaskedEmail(account, {
        forDomain: site?.origin ?? "",
        description: site?.domain ? suggestDescriptionForDomain(site.domain) : "",
        state: "enabled",
      });

      await runInject(tabId, info.frameId, [created.email, account.label, null]);
    } catch (error) {
      const message =
        error instanceof Error ? error.message : "Unexpected error creating masked email.";
      await runInject(tabId, info.frameId, [null, null, message]).catch((injectErr) => {
        console.error("[fastmail-masked-email] Could not show error toast:", injectErr);
      });
    }
  })();
});
