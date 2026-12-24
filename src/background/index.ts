import {
  BackupError,
  type ApplyBackupRequest,
  type ApplyBackupResponse,
  parsePlaintextBackup,
} from "../lib/backup";
import {
  getSidebarAction,
  hasChromeSidePanel,
  isFirefox,
  openActionPopupSync,
  openChromeSidePanelSync,
  openFirefoxSidebarSync,
  setChromeSidePanelBehavior,
  toggleFirefoxSidebarSync,
} from "../lib/browser";
import { extractTabSiteInfo } from "../lib/domain";
import { createMaskedEmail, listMaskedEmails } from "../lib/fastmail";
import { t } from "../lib/i18n";
import {
  hasInlineHostPermission,
  injectInlineHelperIntoActiveTab,
  injectInlineHelperIntoTopFrame,
  syncInlineContentScript,
} from "../lib/inlineHelper";
import {
  buildInlineExistingMasks,
  type InlineAccountSummary,
  type InlineContextResponse,
  type InlineCreateResponse,
  type InlineExistingMask,
  type InlineRelayResponse,
  type InlineRequest,
  type InlineTopFrameMessage,
} from "../lib/inlineProtocol";
import {
  derivePrefixFromDescription,
  suggestDescriptionForDomain,
} from "../lib/serviceDomains";
import {
  MASKED_EMAILS_CACHE_KEY,
  applyBackupToStorage,
  loadMaskedEmailsCache,
  loadStorage,
  onAccountsChanged,
  onChromeSyncChanged,
  onSettingsChanged,
  pullChromeSyncIntoLocal,
  saveMaskedEmailsCache,
  updateAccountMaskDomains,
  updateSettings,
  upsertCachedMaskedEmail,
} from "../lib/storage";
import type { DisplayMode, FastmailAccount, MaskedEmail } from "../lib/types";
import {
  MENU_CONFIGURE_ID,
  buildContextMenuEntries,
  parseCreateAccountId,
} from "./contextMenu";

const ACCOUNT_FETCH_BACKOFF_MS = 60_000;
const IFRAME_RECOVERY_TTL_MS = 2_000;

let menuSyncChain: Promise<void> = Promise.resolve();
let inlineSyncChain: Promise<void> = Promise.resolve();
let chromeSyncPullChain: Promise<void> = Promise.resolve();
let backupApplyChain: Promise<void> = Promise.resolve();
let cachedMasksByAccount: Record<string, MaskedEmail[]> | null = null;
const inflightAccountFetches = new Map<string, Promise<MaskedEmail[] | null>>();
const accountFetchFailedAt = new Map<string, number>();
const suspendedRecoveryByTab = new Map<number, number>();

let lastMenuSignature: string | null = null;
let lastDisplayMode: DisplayMode | null = null;
let lastInlineEnabled: boolean | null = null;

function getContextMenuSignature(accounts: FastmailAccount[]): string {
  return JSON.stringify(buildContextMenuEntries(accounts));
}

function getAccountsCredentialSignature(accounts: FastmailAccount[]): string {
  return accounts
    .map((a) => `${a.id}:${a.apiToken}:${a.apiUrl}:${a.jmapAccountId}`)
    .sort()
    .join("|");
}

async function getMaskedEmailsCache(): Promise<Record<string, MaskedEmail[]>> {
  if (cachedMasksByAccount !== null) {
    return cachedMasksByAccount;
  }
  const loaded = await loadMaskedEmailsCache();
  cachedMasksByAccount = loaded;
  return loaded;
}

function fetchAccountMasksDeduplicated(
  account: FastmailAccount,
): Promise<MaskedEmail[] | null> {
  const existing = inflightAccountFetches.get(account.id);
  if (existing) {
    return existing;
  }

  const promise = listMaskedEmails(account)
    .then((masks) => {
      accountFetchFailedAt.delete(account.id);
      return masks;
    })
    .catch(() => {
      accountFetchFailedAt.set(account.id, Date.now());
      return null;
    })
    .finally(() => {
      if (inflightAccountFetches.get(account.id) === promise) {
        inflightAccountFetches.delete(account.id);
      }
    });

  inflightAccountFetches.set(account.id, promise);
  return promise;
}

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

function syncContextMenus(accounts: FastmailAccount[], signature?: string): Promise<void> {
  const nextSignature = signature ?? getContextMenuSignature(accounts);
  menuSyncChain = menuSyncChain
    .then(async () => {
      await removeAllMenus();
      const entries = buildContextMenuEntries(accounts);
      for (const entry of entries) {
        await createMenu(entry);
      }
      lastMenuSignature = nextSignature;
    })
    .catch((error) => {
      console.error("[masquerade] Failed to sync context menus:", error);
    });
  return menuSyncChain;
}

async function applyDisplayMode(displayMode: DisplayMode): Promise<void> {
  try {
    if (displayMode === "sidepanel") {
      if (!isFirefox() && hasChromeSidePanel()) {
        await chrome.action.setPopup({ popup: "" });
        await setChromeSidePanelBehavior(true);
      } else if (getSidebarAction()) {
        await chrome.action.setPopup({ popup: "" });
      } else {
        await chrome.action.setPopup({ popup: "popup.html" });
      }
    } else {
      if (!isFirefox() && hasChromeSidePanel()) {
        await setChromeSidePanelBehavior(false);
      }
      await chrome.action.setPopup({ popup: "popup.html" });
    }
    lastDisplayMode = displayMode;
  } catch (error) {
    console.error("[masquerade] Failed to apply display mode:", error);
  }
}

function reconcileInlineHelper(enabled: boolean): Promise<void> {
  inlineSyncChain = inlineSyncChain
    .then(async () => {
      if (enabled && !(await hasInlineHostPermission())) {
        await updateSettings({ inlineEmailHelper: false });
        await syncInlineContentScript(false);
        lastInlineEnabled = false;
        return;
      }
      await syncInlineContentScript(enabled);
      lastInlineEnabled = enabled;
    })
    .catch((error) => {
      console.error("[masquerade] Failed to reconcile inline helper:", error);
    });
  return inlineSyncChain;
}

async function syncFromStorage(): Promise<void> {
  let data = await loadStorage();
  if (data.settings.chromeSyncEnabled) {
    const pulled = await pullChromeSyncIntoLocal().catch(() => null);
    if (pulled) {
      data = pulled;
    }
  }
  const { accounts, settings } = data;
  await Promise.all([
    syncContextMenus(accounts),
    applyDisplayMode(settings.displayMode),
    reconcileInlineHelper(settings.inlineEmailHelper),
  ]);
}

function isInlineRequest(value: unknown): value is InlineRequest {
  if (!value || typeof value !== "object") return false;
  const msg = value as { type?: unknown };
  return (
    msg.type === "FME_GET_INLINE_CONTEXT" ||
    msg.type === "FME_CREATE_MASKED_EMAIL" ||
    msg.type === "FME_IFRAME_SHOW_OVERLAY" ||
    msg.type === "FME_IFRAME_UPDATE_RECT" ||
    msg.type === "FME_IFRAME_HIDE_OVERLAY" ||
    msg.type === "FME_IFRAME_SUSPEND_OVERLAY" ||
    msg.type === "FME_IFRAME_CHECK_RECOVERY" ||
    msg.type === "FME_IFRAME_RECONNECT_OVERLAY" ||
    msg.type === "FME_IFRAME_KEY_ACTION" ||
    msg.type === "FME_TOP_RECOVERY_STATE" ||
    msg.type === "FME_TOP_RELAY_TO_CHILD"
  );
}

function sendMessageToTabFrame<T>(
  tabId: number,
  frameId: number,
  message: unknown,
): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      if (typeof chrome === "undefined" || typeof chrome.tabs?.sendMessage !== "function") {
        resolve(null);
        return;
      }
      chrome.tabs.sendMessage(tabId, message, { frameId }, (response: T | undefined) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

function isApplyBackupRequest(value: unknown): value is ApplyBackupRequest {
  if (!value || typeof value !== "object") return false;
  const msg = value as { type?: unknown; rawJson?: unknown };
  return msg.type === "FME_APPLY_BACKUP" && typeof msg.rawJson === "string";
}

function isPrivilegedExtensionSender(sender: chrome.runtime.MessageSender): boolean {
  if (sender.id !== chrome.runtime.id || sender.tab !== undefined) {
    return false;
  }
  if (typeof sender.url === "string" && typeof chrome.runtime.getURL === "function") {
    return sender.url.startsWith(chrome.runtime.getURL(""));
  }
  return true;
}

function handleApplyBackupMessage(rawJson: string): Promise<ApplyBackupResponse> {
  const run = backupApplyChain.then(async (): Promise<ApplyBackupResponse> => {
    try {
      const payload = parsePlaintextBackup(rawJson);
      const canEnableInline = await hasInlineHostPermission();
      const result = await applyBackupToStorage(payload, { canEnableInline });
      if (result.data.settings.inlineEmailHelper) {
        await syncInlineContentScript(true);
        void injectInlineHelperIntoActiveTab();
      }
      return { ok: true, result };
    } catch (error) {
      if (error instanceof BackupError) {
        return { ok: false, errorCode: error.code, error: error.message };
      }
      return {
        ok: false,
        error: error instanceof Error ? error.message : t("errorActionFailed"),
      };
    }
  });
  backupApplyChain = run.then(
    () => undefined,
    () => undefined,
  );
  return run;
}

function toAccountSummary(account: FastmailAccount): InlineAccountSummary {
  const summary: InlineAccountSummary = {
    id: account.id,
    label: account.label,
    username: account.username,
  };
  if (account.defaultMaskDomain) {
    summary.defaultMaskDomain = account.defaultMaskDomain;
  }
  return summary;
}

async function handleGetInlineContext(
  pageUrl: string,
  senderTabUrl?: string,
  isSubframe = false,
): Promise<InlineContextResponse> {
  try {
    const { accounts, selectedAccountId, settings } = await loadStorage();
    const site =
      (isSubframe && senderTabUrl ? extractTabSiteInfo(senderTabUrl) : null) ??
      extractTabSiteInfo(pageUrl || senderTabUrl);
    const resolvedSelectedAccountId =
      selectedAccountId && accounts.some((acc) => acc.id === selectedAccountId)
        ? selectedAccountId
        : (accounts[0]?.id ?? null);

    let existingMasks: InlineExistingMask[] = [];
    const detectedDomains: Record<string, string> = {};

    if (settings.inlineEmailHelper && settings.inlineShowExisting && site?.domain && accounts.length > 0) {
      const cache = await getMaskedEmailsCache();
      const now = Date.now();
      const uncachedAccounts = accounts.filter((acc) => {
        if (Object.prototype.hasOwnProperty.call(cache, acc.id)) {
          return false;
        }
        const failedAt = accountFetchFailedAt.get(acc.id);
        if (failedAt !== undefined && now - failedAt < ACCOUNT_FETCH_BACKOFF_MS) {
          return false;
        }
        return true;
      });

      let effectiveCache = cache;
      if (uncachedAccounts.length > 0) {
        const results = await Promise.all(
          uncachedAccounts.map((acc) => fetchAccountMasksDeduplicated(acc)),
        );
        let cacheUpdated = false;
        const nextCache: Record<string, MaskedEmail[]> = { ...cache };

        results.forEach((masks, idx) => {
          const acc = uncachedAccounts[idx]!;
          if (masks !== null) {
            nextCache[acc.id] = masks;
            cacheUpdated = true;
            const sample =
              masks.find((m) => m.state !== "deleted" && m.email.includes("@")) ??
              masks.find((m) => m.email.includes("@"));
            const domain = sample?.email.split("@")[1];
            if (domain && domain !== acc.defaultMaskDomain) {
              detectedDomains[acc.id] = domain;
            }
          }
        });

        if (cacheUpdated) {
          effectiveCache = nextCache;
          cachedMasksByAccount = nextCache;
          await saveMaskedEmailsCache(nextCache).catch(() => {});
        }
        if (Object.keys(detectedDomains).length > 0) {
          void updateAccountMaskDomains(detectedDomains).catch(() => {});
        }
      }

      existingMasks = buildInlineExistingMasks(accounts, effectiveCache, site.domain);
    }

    return {
      ok: true,
      enabled: settings.inlineEmailHelper,
      showExisting: settings.inlineShowExisting,
      autoPrefixAddresses: settings.autoPrefixAddresses,
      theme: settings.theme,
      siteDomain: site?.domain ?? "",
      siteOrigin: site?.origin ?? "",
      suggestedDescription: site?.domain ? suggestDescriptionForDomain(site.domain) : "",
      accounts: accounts.map((acc) =>
        toAccountSummary(
          detectedDomains[acc.id]
            ? { ...acc, defaultMaskDomain: detectedDomains[acc.id] }
            : acc,
        ),
      ),
      selectedAccountId: resolvedSelectedAccountId,
      existingMasks,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : t("errorLoadFastmailContext"),
    };
  }
}

async function handleCreateMaskedEmailMessage(
  request: Extract<InlineRequest, { type: "FME_CREATE_MASKED_EMAIL" }>,
): Promise<InlineCreateResponse> {
  try {
    const { accounts } = await loadStorage();
    const account = accounts.find((acc) => acc.id === request.accountId);
    if (!account) {
      return {
        ok: false,
        error: t("errorInlineAccountNotFound"),
      };
    }

    const created = await createMaskedEmail(account, {
      forDomain: request.forDomain,
      description: request.description,
      emailPrefix: request.emailPrefix || undefined,
      state: "enabled",
    });

    await upsertCachedMaskedEmail(account.id, created).catch(() => {});

    const createdDomain = created.email.split("@")[1];
    if (createdDomain && createdDomain !== account.defaultMaskDomain) {
      void updateAccountMaskDomains({ [account.id]: createdDomain }).catch(() => {});
    }

    return {
      ok: true,
      email: created.email,
      accountId: account.id,
      accountLabel: account.label,
      description: created.description,
      forDomain: created.forDomain,
    };
  } catch (error) {
    return {
      ok: false,
      error: error instanceof Error ? error.message : t("errorUnexpectedCreateMask"),
    };
  }
}

interface InjectToastLabels {
  copy: string;
  copied: string;
  failed: string;
  dismiss: string;
  defaultError: string;
  filledTitle: string;
  createdTitle: string;
}

interface InjectExecutionOptions {
  fill?: boolean;
  showToast?: boolean;
  filledOverride?: boolean;
}

/**
 * Injected into the active frame on context-menu click.
 * Must remain completely self-contained (no outer closures).
 */
function injectEmailAndToast(
  email: string | null,
  errorMessage: string | null,
  labels: InjectToastLabels,
  options?: InjectExecutionOptions,
): boolean {
  const shouldFill = options?.fill !== false;
  const shouldShowToast = options?.showToast !== false;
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
      copyBtn.textContent = labels.copy;
      copyBtn.addEventListener("click", () => {
        navigator.clipboard?.writeText(copyValue).then(
          () => {
            copyBtn.textContent = labels.copied;
          },
          () => {
            copyBtn.textContent = labels.failed;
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
    dismissBtn.setAttribute("aria-label", labels.dismiss);
    dismissBtn.title = labels.dismiss;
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
    if (shouldShowToast) {
      showToast("Masquerade", errorMessage || labels.defaultError, true);
    }
    return false;
  }

  let filled = Boolean(options?.filledOverride);
  if (shouldFill) {
    let active: Element | null = document.activeElement;
    while (active?.shadowRoot?.activeElement) {
      active = active.shadowRoot.activeElement;
    }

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
  }

  if (shouldShowToast) {
    showToast(filled ? labels.filledTitle : labels.createdTitle, email, false, email);
  }
  return filled;
}

function buildInjectToastLabels(accountLabel: string | null): InjectToastLabels {
  return {
    copy: t("copy"),
    copied: t("copied"),
    failed: t("failed"),
    dismiss: t("dismiss"),
    defaultError: t("errorCreateMaskedEmailFailed"),
    filledTitle: accountLabel
      ? t("toastMaskedEmailFilledAccount", [accountLabel])
      : t("toastMaskedEmailFilled"),
    createdTitle: accountLabel
      ? t("toastMaskedEmailCreatedAccount", [accountLabel])
      : t("toastMaskedEmailCreated"),
  };
}

async function runInject(
  tabId: number,
  frameId: number | undefined,
  email: string | null,
  accountLabel: string | null,
  errorMessage: string | null,
): Promise<void> {
  const labels = buildInjectToastLabels(accountLabel);

  if (frameId !== undefined && frameId > 0) {
    if (errorMessage || !email) {
      try {
        await chrome.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          func: injectEmailAndToast,
          args: [email, errorMessage, labels, { fill: false, showToast: true }],
        });
        return;
      } catch {
        // Fall back to showing the error toast in the originating frame.
      }
    } else {
      const fillResults = await chrome.scripting.executeScript({
        target: { tabId, frameIds: [frameId] },
        func: injectEmailAndToast,
        args: [email, null, labels, { fill: true, showToast: false }],
      });
      const filled = Boolean(fillResults?.[0]?.result);
      try {
        await chrome.scripting.executeScript({
          target: { tabId, frameIds: [0] },
          func: injectEmailAndToast,
          args: [email, null, labels, { fill: false, showToast: true, filledOverride: filled }],
        });
        return;
      } catch {
        await chrome.scripting.executeScript({
          target: { tabId, frameIds: [frameId] },
          func: injectEmailAndToast,
          args: [email, null, labels, { fill: false, showToast: true, filledOverride: filled }],
        });
        return;
      }
    }
  }

  const target: chrome.scripting.InjectionTarget =
    frameId !== undefined ? { tabId, frameIds: [frameId] } : { tabId };

  await chrome.scripting.executeScript({
    target,
    func: injectEmailAndToast,
    args: [email, errorMessage, labels],
  });
}

chrome.runtime.onInstalled.addListener(() => {
  void syncFromStorage();
});

chrome.runtime.onStartup.addListener(() => {
  void syncFromStorage();
});

chrome.storage.onChanged.addListener((changes, areaName) => {
  if (areaName === "local" && changes[MASKED_EMAILS_CACHE_KEY]) {
    cachedMasksByAccount = null;
  }
});

onChromeSyncChanged(() => {
  chromeSyncPullChain = chromeSyncPullChain
    .then(async () => {
      await pullChromeSyncIntoLocal();
    })
    .catch((error) => {
      console.error("[masquerade] Failed to pull Chrome Sync changes:", error);
    });
});

onAccountsChanged((accounts, prevAccounts) => {
  const nextCredSig = getAccountsCredentialSignature(accounts);
  const prevCredSig = prevAccounts ? getAccountsCredentialSignature(prevAccounts) : undefined;
  if (prevCredSig === undefined || nextCredSig !== prevCredSig) {
    accountFetchFailedAt.clear();
  }

  const nextMenuSig = getContextMenuSignature(accounts);
  const prevMenuSig = prevAccounts ? getContextMenuSignature(prevAccounts) : lastMenuSignature;
  if (prevMenuSig !== null && nextMenuSig === prevMenuSig) {
    lastMenuSignature = nextMenuSig;
    return;
  }
  void syncContextMenus(accounts, nextMenuSig);
});

onSettingsChanged((settings, prevSettings) => {
  const prevDisplayMode = prevSettings?.displayMode ?? lastDisplayMode;
  if (prevDisplayMode === null || settings.displayMode !== prevDisplayMode) {
    void applyDisplayMode(settings.displayMode);
  }

  const prevInlineEnabled = prevSettings?.inlineEmailHelper ?? lastInlineEnabled;
  if (prevInlineEnabled === null || settings.inlineEmailHelper !== prevInlineEnabled) {
    void reconcileInlineHelper(settings.inlineEmailHelper);
  }
});

chrome.action?.onClicked?.addListener(() => {
  if (!getSidebarAction()) return;
  const togglePromise = toggleFirefoxSidebarSync();
  if (togglePromise) {
    void togglePromise.catch(() => {});
  }
});

chrome.permissions?.onAdded?.addListener(() => {
  void (async () => {
    await backupApplyChain;
    if (!(await hasInlineHostPermission())) return;
    const { settings } = await loadStorage();
    if (!settings.inlineEmailHelper) {
      await updateSettings({ inlineEmailHelper: true });
      await syncInlineContentScript(true);
      void injectInlineHelperIntoActiveTab();
    } else {
      await syncInlineContentScript(true);
    }
  })().catch((error) => {
    console.error("[masquerade] Failed to handle added permissions:", error);
  });
});

chrome.permissions?.onRemoved?.addListener(() => {
  void (async () => {
    if (await hasInlineHostPermission()) return;
    const { settings } = await loadStorage();
    if (settings.inlineEmailHelper) {
      await updateSettings({ inlineEmailHelper: false });
    }
    await syncInlineContentScript(false);
  })();
});

chrome.runtime.onMessage.addListener((message, sender, sendResponse) => {
  if (sender.id !== chrome.runtime.id) {
    return false;
  }

  if (isApplyBackupRequest(message)) {
    if (!isPrivilegedExtensionSender(sender)) {
      return false;
    }
    void handleApplyBackupMessage(message.rawJson).then(sendResponse);
    return true;
  }

  if (!isInlineRequest(message)) {
    return false;
  }

  if (message.type === "FME_GET_INLINE_CONTEXT") {
    const isSubframe = typeof sender.frameId === "number" && sender.frameId > 0;
    void handleGetInlineContext(message.pageUrl, sender.tab?.url, isSubframe).then(sendResponse);
    return true;
  }

  if (message.type === "FME_CREATE_MASKED_EMAIL") {
    void handleCreateMaskedEmailMessage(message).then(sendResponse);
    return true;
  }

  if (message.type === "FME_TOP_RECOVERY_STATE") {
    const tabId = sender.tab?.id;
    if (tabId === undefined || sender.frameId !== 0) {
      sendResponse({ ok: false } satisfies InlineRelayResponse);
      return false;
    }
    if (message.active) {
      suspendedRecoveryByTab.set(tabId, Date.now() + IFRAME_RECOVERY_TTL_MS);
    } else {
      suspendedRecoveryByTab.delete(tabId);
    }
    sendResponse({ ok: true } satisfies InlineRelayResponse);
    return false;
  }

  if (message.type === "FME_IFRAME_CHECK_RECOVERY") {
    const tabId = sender.tab?.id;
    const sourceFrameId = sender.frameId;
    if (tabId === undefined || typeof sourceFrameId !== "number" || sourceFrameId <= 0) {
      sendResponse({ ok: false } satisfies InlineRelayResponse);
      return false;
    }
    const expiresAt = suspendedRecoveryByTab.get(tabId);
    const recoveryPending = expiresAt !== undefined && Date.now() <= expiresAt;
    if (!recoveryPending && expiresAt !== undefined) {
      suspendedRecoveryByTab.delete(tabId);
    }
    sendResponse({ ok: true, recoveryPending } satisfies InlineRelayResponse);
    return false;
  }

  if (
    message.type === "FME_IFRAME_SHOW_OVERLAY" ||
    message.type === "FME_IFRAME_UPDATE_RECT" ||
    message.type === "FME_IFRAME_HIDE_OVERLAY" ||
    message.type === "FME_IFRAME_SUSPEND_OVERLAY" ||
    message.type === "FME_IFRAME_RECONNECT_OVERLAY" ||
    message.type === "FME_IFRAME_KEY_ACTION"
  ) {
    const tabId = sender.tab?.id;
    const sourceFrameId = sender.frameId;
    if (tabId === undefined || typeof sourceFrameId !== "number" || sourceFrameId <= 0) {
      sendResponse({ ok: false } satisfies InlineRelayResponse);
      return false;
    }

    let forwarded: InlineTopFrameMessage;
    if (message.type === "FME_IFRAME_SHOW_OVERLAY") {
      suspendedRecoveryByTab.delete(tabId);
      forwarded = {
        type: "FME_TOP_SHOW_OVERLAY",
        sessionId: message.sessionId,
        pingId: message.pingId,
        sourceFrameId,
        context: message.context,
        inputVisible: message.inputVisible,
      };
    } else if (message.type === "FME_IFRAME_UPDATE_RECT") {
      forwarded = {
        type: "FME_TOP_UPDATE_RECT",
        sessionId: message.sessionId,
        pingId: message.pingId,
        sourceFrameId,
        localRect: message.localRect,
        inputVisible: message.inputVisible,
      };
    } else if (message.type === "FME_IFRAME_HIDE_OVERLAY") {
      if (!message.onlyIfUnmounted) {
        suspendedRecoveryByTab.delete(tabId);
      }
      forwarded = {
        type: "FME_TOP_HIDE_OVERLAY",
        sessionId: message.sessionId,
        sourceFrameId,
        onlyIfUnmounted: message.onlyIfUnmounted,
      };
    } else if (message.type === "FME_IFRAME_SUSPEND_OVERLAY") {
      suspendedRecoveryByTab.set(tabId, Date.now() + IFRAME_RECOVERY_TTL_MS);
      forwarded = {
        type: "FME_TOP_SUSPEND_OVERLAY",
        sessionId: message.sessionId,
        sourceFrameId,
      };
    } else if (message.type === "FME_IFRAME_RECONNECT_OVERLAY") {
      const expiresAt = suspendedRecoveryByTab.get(tabId);
      if (expiresAt === undefined || Date.now() > expiresAt) {
        suspendedRecoveryByTab.delete(tabId);
        sendResponse({ ok: false } satisfies InlineRelayResponse);
        return false;
      }
      forwarded = {
        type: "FME_TOP_RECONNECT_OVERLAY",
        pingId: message.pingId,
        sourceFrameId,
        inputVisible: message.inputVisible,
      };
    } else {
      forwarded = {
        type: "FME_TOP_KEY_ACTION",
        sessionId: message.sessionId,
        sourceFrameId,
        action: message.action,
      };
    }

    void (async () => {
      let res = await sendMessageToTabFrame<InlineRelayResponse>(tabId, 0, forwarded);
      if (!res && message.type === "FME_IFRAME_SHOW_OVERLAY") {
        const injected = await injectInlineHelperIntoTopFrame(tabId, sender.tab?.url);
        if (injected) {
          res = await sendMessageToTabFrame<InlineRelayResponse>(tabId, 0, forwarded);
        }
      }
      sendResponse(res ?? ({ ok: false } satisfies InlineRelayResponse));
    })();
    return true;
  }

  if (message.type === "FME_TOP_RELAY_TO_CHILD") {
    const tabId = sender.tab?.id;
    if (
      tabId === undefined ||
      sender.frameId !== 0 ||
      !Number.isInteger(message.targetFrameId) ||
      message.targetFrameId <= 0
    ) {
      sendResponse({ ok: false } satisfies InlineRelayResponse);
      return false;
    }

    void sendMessageToTabFrame<InlineRelayResponse>(
      tabId,
      message.targetFrameId,
      message.payload,
    ).then((res) => {
      sendResponse(res ?? ({ ok: false } satisfies InlineRelayResponse));
    });
    return true;
  }

  return false;
});

chrome.contextMenus.onClicked.addListener((info, tab) => {
  const tabId = tab?.id;
  if (tabId === undefined) return;

  if (info.menuItemId === MENU_CONFIGURE_ID) {
    const windowId = tab?.windowId;
    if (getSidebarAction()) {
      const mode = lastDisplayMode ?? "sidepanel";
      const openPromise = mode !== "popup" ? openFirefoxSidebarSync() : openActionPopupSync();
      void (async () => {
        if (openPromise) {
          try {
            await openPromise;
            return;
          } catch {
            // Fall through to toast fallback.
          }
        }
        await runInject(tabId, info.frameId, null, null, t("toastClickToolbarToAddToken")).catch(
          () => {},
        );
      })();
      return;
    }

    void (async () => {
      const { settings } = await loadStorage();
      if (!isFirefox() && settings.displayMode === "sidepanel" && windowId !== undefined) {
        const panelPromise = openChromeSidePanelSync(windowId);
        if (panelPromise) {
          try {
            await panelPromise;
            return;
          } catch {
            // Fall through to popup/toast fallback.
          }
        }
      }
      const popupPromise = openActionPopupSync(windowId);
      if (popupPromise) {
        try {
          await popupPromise;
          return;
        } catch {
          // Fall through to toast.
        }
      }
      await runInject(tabId, info.frameId, null, null, t("toastClickToolbarToAddToken")).catch(
        () => {},
      );
    })();
    return;
  }

  const accountId = parseCreateAccountId(info.menuItemId);
  if (!accountId) return;

  const pageUrl = info.pageUrl || tab?.url;

  void (async () => {
    try {
      const { accounts, settings } = await loadStorage();
      const account = accounts.find((a) => a.id === accountId);
      if (!account) {
        await runInject(tabId, info.frameId, null, null, t("errorContextMenuAccountNotFound"));
        return;
      }

      const site = extractTabSiteInfo(pageUrl);
      const suggestedDescription = site?.domain ? suggestDescriptionForDomain(site.domain) : "";
      const emailPrefix =
        settings.autoPrefixAddresses && suggestedDescription
          ? derivePrefixFromDescription(suggestedDescription)
          : "";
      const created = await createMaskedEmail(account, {
        forDomain: site?.origin ?? "",
        description: suggestedDescription,
        emailPrefix: emailPrefix || undefined,
        state: "enabled",
      });

      await upsertCachedMaskedEmail(account.id, created).catch(() => {});
      const createdDomain = created.email.split("@")[1];
      if (createdDomain && createdDomain !== account.defaultMaskDomain) {
        void updateAccountMaskDomains({ [account.id]: createdDomain }).catch(() => {});
      }

      await runInject(tabId, info.frameId, created.email, account.label, null).catch(() => {
        // Restricted pages (e.g. Chrome Web Store, chrome://) block script injection.
        // The masked email is already created and synced into the local cache.
      });
    } catch (error) {
      const message =
        error instanceof Error ? error.message : t("errorUnexpectedCreateMask");
      await runInject(tabId, info.frameId, null, null, message).catch((injectErr) => {
        console.error("[masquerade] Could not show error toast:", injectErr);
      });
    }
  })();
});
