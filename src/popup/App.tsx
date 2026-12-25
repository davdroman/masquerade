import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  closeFirefoxSidebarSync,
  getSidebarAction,
  isFirefox,
  openActionPopupSync,
  openChromeSidePanelSync,
  openFirefoxSidebarSync,
  setChromeSidePanelBehavior,
} from "../lib/browser";
import { extractTabSiteInfo, matchesDomain, type TabSiteInfo } from "../lib/domain";
import { seedLocalFavicon } from "../lib/favicon";
import {
  createMaskedEmail,
  destroyMaskedEmail,
  listMaskedEmails,
  updateMaskedEmail,
} from "../lib/fastmail";
import { t } from "../lib/i18n";
import {
  injectInlineHelperIntoActiveTab,
  requestInlineHostPermission,
  syncInlineContentScript,
} from "../lib/inlineHelper";
import {
  resolveMaskDomain,
  suggestDescriptionForDomain,
  type ResolvedDomain,
} from "../lib/serviceDomains";
import {
  ALL_ACCOUNTS_FILTER,
  DEFAULT_SETTINGS,
  type InlineHelperPromptState,
  addAccount,
  loadInlineHelperPromptState,
  loadMaskedEmailsCache,
  loadStorage,
  onAccountsChanged,
  onInlineHelperPromptStateChanged,
  onMaskedEmailsCacheChanged,
  onSettingsChanged,
  removeAccount,
  renameAccount,
  reorderAccounts,
  saveInlineHelperPromptState,
  saveMaskedEmailsCache,
  saveSelectedAccountId,
  updateAccountMaskDomains,
  updateSettings,
} from "../lib/storage";
import type {
  CreateMaskedEmailInput,
  DisplayMode,
  ExtensionSettings,
  FastmailAccount,
  MaskedEmail,
  MaskedEmailWithAccount,
  StorageData,
  UpdateMaskedEmailInput,
} from "../lib/types";
import { AccountsView } from "./components/AccountsView";
import { CreateMaskForm } from "./components/CreateMaskForm";
import {
  CheckIcon,
  CloseIcon,
  CopyIcon,
  PopupWindowIcon,
  RefreshIcon,
  SettingsIcon,
  SidePanelIcon,
} from "./components/Icons";
import { MaskItem } from "./components/MaskItem";
import { renderLocalizedSlots } from "./components/LocalizedMessage";
import { SiteIcon } from "./components/SiteIcon";

type ViewMode = "masks" | "settings";
type StateFilter = "active" | "disabled" | "deleted" | "all";
type LingerPhase = "lingering" | "exiting";

const PAGE_SIZE = 50;
const LINGER_DURATION_MS = 2000;
const EXIT_ANIMATION_MS = 220;
const ENTER_ANIMATION_MS = 260;
const RECENTLY_CREATED_DISMISS_MS = 7000;

function seedFaviconFromTab(tab: chrome.tabs.Tab | undefined): void {
  if (!isFirefox() || !tab?.url || !tab.favIconUrl) return;
  const site = extractTabSiteInfo(tab.url);
  if (site?.domain) {
    seedLocalFavicon(site.domain, tab.favIconUrl);
  }
}

function prefersReducedMotion(): boolean {
  return (
    typeof window !== "undefined" &&
    typeof window.matchMedia === "function" &&
    window.matchMedia("(prefers-reduced-motion: reduce)").matches
  );
}

interface PreparedMask {
  mask: MaskedEmailWithAccount;
  resolvedDomain: ResolvedDomain | null;
  searchHaystack: string;
}

function getAccountSyncSignature(account: FastmailAccount): string {
  return `${account.apiToken}:${account.apiUrl}:${account.jmapAccountId}`;
}

function areAccountsEqual(a: FastmailAccount[], b: FastmailAccount[]): boolean {
  if (a.length !== b.length) return false;
  for (let i = 0; i < a.length; i += 1) {
    const left = a[i]!;
    const right = b[i]!;
    if (
      left.id !== right.id ||
      left.label !== right.label ||
      left.username !== right.username ||
      left.apiToken !== right.apiToken ||
      left.jmapAccountId !== right.jmapAccountId ||
      left.apiUrl !== right.apiUrl ||
      left.addedAt !== right.addedAt ||
      (left.defaultMaskDomain ?? undefined) !== (right.defaultMaskDomain ?? undefined)
    ) {
      return false;
    }
  }
  return true;
}

function compareCreatedAtDesc(a: { createdAt: string }, b: { createdAt: string }): number {
  return b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0;
}

function prepareMask(mask: MaskedEmail, account: FastmailAccount): PreparedMask {
  const enriched: MaskedEmailWithAccount = {
    ...mask,
    accountId: account.id,
    accountLabel: account.label,
    accountUsername: account.username,
  };
  const resolvedDomain = resolveMaskDomain(enriched);
  const searchHaystack =
    `${enriched.email} ${enriched.forDomain} ${resolvedDomain?.domain ?? ""} ${enriched.description} ${enriched.state} ${enriched.createdBy} ${enriched.accountLabel}`.toLowerCase();
  return {
    mask: enriched,
    resolvedDomain,
    searchHaystack,
  };
}

interface AppProps {
  surface: DisplayMode;
}

export function App({ surface }: AppProps) {
  const [initialized, setInitialized] = useState(false);
  const [accounts, setAccounts] = useState<FastmailAccount[]>([]);
  const [selectedAccountId, setSelectedAccountId] = useState<string | null>(null);
  const [settings, setSettings] = useState<ExtensionSettings>(DEFAULT_SETTINGS);
  const [view, setView] = useState<ViewMode>("masks");

  const [currentSite, setCurrentSite] = useState<TabSiteInfo | null>(null);
  const [masksByAccount, setMasksByAccount] = useState<Record<string, MaskedEmail[]>>({});
  const [loading, setLoading] = useState(false);
  const [hasLoadedOnce, setHasLoadedOnce] = useState(false);
  const [loadErrors, setLoadErrors] = useState<string[]>([]);

  const [searchQuery, setSearchQuery] = useState("");
  const [stateFilter, setStateFilter] = useState<StateFilter>("active");
  const [visibleLimit, setVisibleLimit] = useState(PAGE_SIZE);
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [recentlyCreated, setRecentlyCreated] = useState<{
    email: string;
    accountLabel: string;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [inlineHelperPrompt, setInlineHelperPrompt] = useState<InlineHelperPromptState | null>(null);
  const [inlineBannerError, setInlineBannerError] = useState<string | null>(null);
  const [inlineBannerBusy, setInlineBannerBusy] = useState(false);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);
  const [lingeringStates, setLingeringStates] = useState<Map<string, LingerPhase>>(
    () => new Map(),
  );
  const [newlyAddedKeys, setNewlyAddedKeys] = useState<Set<string>>(() => new Set());

  const searchInputRef = useRef<HTMLInputElement>(null);
  const contentRef = useRef<HTMLElement>(null);
  const loadMoreSentinelRef = useRef<HTMLDivElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const recentlyCreatedTimerRef = useRef<number | null>(null);
  const recentlyCreatedRemainingRef = useRef(RECENTLY_CREATED_DISMISS_MS);
  const recentlyCreatedStartedAtRef = useRef<number | null>(null);
  const recentlyCreatedHoveredRef = useRef(false);
  const recentlyCreatedFocusedRef = useRef(false);
  const clearSiteTimerRef = useRef<number | null>(null);
  const currentWindowIdRef = useRef<number | undefined>(undefined);
  const lingerTimersRef = useRef<Map<string, number>>(new Map());
  const newlyAddedTimersRef = useRef<Map<string, number>>(new Map());
  const stateFilterRef = useRef<StateFilter>(stateFilter);
  stateFilterRef.current = stateFilter;
  const accountsRef = useRef<FastmailAccount[]>(accounts);
  accountsRef.current = accounts;
  const masksByAccountRef = useRef<Record<string, MaskedEmail[]>>({});
  const syncedAccountsRef = useRef<Map<string, string>>(new Map());
  const fetchRequestIdRef = useRef(0);

  const clearLingerKey = useCallback((key: string) => {
    const timer = lingerTimersRef.current.get(key);
    if (timer !== undefined) {
      window.clearTimeout(timer);
      lingerTimersRef.current.delete(key);
    }
    setLingeringStates((prev) => {
      if (!prev.has(key)) return prev;
      const next = new Map(prev);
      next.delete(key);
      return next;
    });
  }, []);

  const clearAllLingering = useCallback(() => {
    for (const timer of lingerTimersRef.current.values()) {
      window.clearTimeout(timer);
    }
    lingerTimersRef.current.clear();
    setLingeringStates((prev) => (prev.size === 0 ? prev : new Map()));
  }, []);

  const scheduleLingerKey = useCallback((key: string) => {
    const existingTimer = lingerTimersRef.current.get(key);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    setLingeringStates((prev) => {
      if (prev.get(key) === "lingering") return prev;
      const next = new Map(prev);
      next.set(key, "lingering");
      return next;
    });
    const timer = window.setTimeout(() => {
      if (prefersReducedMotion()) {
        lingerTimersRef.current.delete(key);
        setLingeringStates((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
        return;
      }

      setLingeringStates((prev) => {
        if (!prev.has(key) || prev.get(key) === "exiting") return prev;
        const next = new Map(prev);
        next.set(key, "exiting");
        return next;
      });

      const exitTimer = window.setTimeout(() => {
        lingerTimersRef.current.delete(key);
        setLingeringStates((prev) => {
          if (!prev.has(key)) return prev;
          const next = new Map(prev);
          next.delete(key);
          return next;
        });
      }, EXIT_ANIMATION_MS);
      lingerTimersRef.current.set(key, exitTimer);
    }, LINGER_DURATION_MS);
    lingerTimersRef.current.set(key, timer);
  }, []);

  const markNewlyAdded = useCallback((key: string) => {
    if (prefersReducedMotion()) return;
    const existingTimer = newlyAddedTimersRef.current.get(key);
    if (existingTimer !== undefined) {
      window.clearTimeout(existingTimer);
    }
    setNewlyAddedKeys((prev) => {
      if (prev.has(key)) return prev;
      const next = new Set(prev);
      next.add(key);
      return next;
    });
    const timer = window.setTimeout(() => {
      newlyAddedTimersRef.current.delete(key);
      setNewlyAddedKeys((prev) => {
        if (!prev.has(key)) return prev;
        const next = new Set(prev);
        next.delete(key);
        return next;
      });
    }, ENTER_ANIMATION_MS);
    newlyAddedTimersRef.current.set(key, timer);
  }, []);

  const commitMasksByAccount = useCallback(
    (updater: (prev: Record<string, MaskedEmail[]>) => Record<string, MaskedEmail[]>) => {
      const next = updater(masksByAccountRef.current);
      masksByAccountRef.current = next;
      setMasksByAccount(next);
      void saveMaskedEmailsCache(next);
    },
    [],
  );

  const copyToClipboard = useCallback((email: string) => {
    void navigator.clipboard.writeText(email).then(() => {
      setCopiedEmail(email);
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      copyTimerRef.current = window.setTimeout(() => {
        setCopiedEmail((current) => (current === email ? null : current));
      }, 1800);
    });
  }, []);

  const clearRecentlyCreatedTimer = useCallback(() => {
    if (recentlyCreatedTimerRef.current !== null) {
      window.clearTimeout(recentlyCreatedTimerRef.current);
      recentlyCreatedTimerRef.current = null;
    }
    recentlyCreatedStartedAtRef.current = null;
  }, []);

  const pauseRecentlyCreatedDismiss = useCallback(() => {
    if (recentlyCreatedTimerRef.current !== null) {
      window.clearTimeout(recentlyCreatedTimerRef.current);
      recentlyCreatedTimerRef.current = null;
      if (recentlyCreatedStartedAtRef.current !== null) {
        const elapsed = Date.now() - recentlyCreatedStartedAtRef.current;
        recentlyCreatedRemainingRef.current = Math.max(
          0,
          recentlyCreatedRemainingRef.current - elapsed,
        );
        recentlyCreatedStartedAtRef.current = null;
      }
    }
  }, []);

  const scheduleRecentlyCreatedDismiss = useCallback(() => {
    if (recentlyCreatedHoveredRef.current || recentlyCreatedFocusedRef.current) {
      return;
    }
    clearRecentlyCreatedTimer();
    const remaining = recentlyCreatedRemainingRef.current;
    if (remaining <= 0) {
      setRecentlyCreated(null);
      return;
    }
    recentlyCreatedStartedAtRef.current = Date.now();
    recentlyCreatedTimerRef.current = window.setTimeout(() => {
      recentlyCreatedTimerRef.current = null;
      recentlyCreatedStartedAtRef.current = null;
      setRecentlyCreated(null);
    }, remaining);
  }, [clearRecentlyCreatedTimer]);

  useEffect(() => {
    if (!recentlyCreated) {
      recentlyCreatedHoveredRef.current = false;
      recentlyCreatedFocusedRef.current = false;
      recentlyCreatedRemainingRef.current = RECENTLY_CREATED_DISMISS_MS;
      clearRecentlyCreatedTimer();
      return;
    }
    recentlyCreatedRemainingRef.current = RECENTLY_CREATED_DISMISS_MS;
    scheduleRecentlyCreatedDismiss();
    return clearRecentlyCreatedTimer;
  }, [recentlyCreated, scheduleRecentlyCreatedDismiss, clearRecentlyCreatedTimer]);

  useEffect(() => {
    return () => {
      fetchRequestIdRef.current += 1;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
      if (recentlyCreatedTimerRef.current !== null) {
        window.clearTimeout(recentlyCreatedTimerRef.current);
      }
      if (clearSiteTimerRef.current !== null) {
        window.clearTimeout(clearSiteTimerRef.current);
      }
      for (const timer of lingerTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      lingerTimersRef.current.clear();
      for (const timer of newlyAddedTimersRef.current.values()) {
        window.clearTimeout(timer);
      }
      newlyAddedTimersRef.current.clear();
    };
  }, []);

  const applyTabSite = useCallback((tab: chrome.tabs.Tab | undefined) => {
    seedFaviconFromTab(tab);
    if (tab?.windowId !== undefined && tab.windowId !== chrome.windows?.WINDOW_ID_NONE) {
      currentWindowIdRef.current = tab.windowId;
    }
    const rawUrl = tab?.pendingUrl || tab?.url;
    const next = extractTabSiteInfo(rawUrl);

    if (next) {
      if (clearSiteTimerRef.current !== null) {
        window.clearTimeout(clearSiteTimerRef.current);
        clearSiteTimerRef.current = null;
      }
      setCurrentSite((prev) =>
        prev?.origin === next.origin && prev?.domain === next.domain ? prev : next,
      );
      return;
    }

    // While a new or navigating tab is still loading without a resolved URL yet,
    // wait briefly before clearing Current Site so same-site tab opens don't flicker.
    if (tab?.status === "loading") {
      if (clearSiteTimerRef.current === null) {
        clearSiteTimerRef.current = window.setTimeout(() => {
          clearSiteTimerRef.current = null;
          setCurrentSite((prev) => (prev === null ? prev : null));
        }, 180);
      }
      return;
    }

    if (clearSiteTimerRef.current !== null) {
      window.clearTimeout(clearSiteTimerRef.current);
      clearSiteTimerRef.current = null;
    }
    setCurrentSite((prev) => (prev === null ? prev : null));
  }, []);

  const refreshActiveTabSite = useCallback(async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      applyTabSite(tabs[0]);
    } catch {
      applyTabSite(undefined);
    }
  }, [applyTabSite]);

  // Load accounts, cached masks, settings, and active tab in parallel on mount.
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const [storage, cachedMasks, promptState, tabs, allTabs, currentWindowId] = await Promise.all([
        loadStorage(),
        loadMaskedEmailsCache(),
        loadInlineHelperPromptState(),
        chrome.tabs
          .query({ active: true, lastFocusedWindow: true })
          .catch(() => [] as chrome.tabs.Tab[]),
        isFirefox()
          ? chrome.tabs.query({}).catch(() => [] as chrome.tabs.Tab[])
          : Promise.resolve([] as chrome.tabs.Tab[]),
        chrome.windows
          ?.getCurrent?.()
          .then((win) => win.id)
          .catch(() => undefined) ?? Promise.resolve(undefined),
      ]);
      if (cancelled) return;

      for (const tab of allTabs) {
        seedFaviconFromTab(tab);
      }
      seedFaviconFromTab(tabs[0]);

      if (currentWindowId !== undefined) {
        currentWindowIdRef.current = currentWindowId;
      } else if (tabs[0]?.windowId !== undefined) {
        currentWindowIdRef.current = tabs[0].windowId;
      }

      const validAccountIds = new Set(storage.accounts.map((a) => a.id));
      const hydratedMasks: Record<string, MaskedEmail[]> = {};
      for (const [accountId, list] of Object.entries(cachedMasks)) {
        if (validAccountIds.has(accountId)) {
          hydratedMasks[accountId] = list;
        }
      }

      masksByAccountRef.current = hydratedMasks;
      setMasksByAccount(hydratedMasks);
      accountsRef.current = storage.accounts;
      setAccounts(storage.accounts);
      setSelectedAccountId(storage.selectedAccountId);
      setSettings(storage.settings);
      setInlineHelperPrompt(storage.settings.inlineEmailHelper ? "dismissed" : promptState);
      setCurrentSite(extractTabSiteInfo(tabs[0]?.pendingUrl || tabs[0]?.url));
      if (storage.accounts.length === 0) {
        setView("settings");
      } else {
        setLoading(true);
      }
      setInitialized(true);
    }

    void bootstrap();
    return () => {
      cancelled = true;
    };
  }, []);

  // Keep settings in sync if changed in another surface.
  useEffect(() => {
    return onSettingsChanged((next) => {
      setSettings(next);
      if (next.inlineEmailHelper) {
        setInlineHelperPrompt("dismissed");
        setInlineBannerError(null);
      }
    });
  }, []);

  useEffect(() => {
    return onInlineHelperPromptStateChanged((next) => {
      setInlineHelperPrompt(next);
      if (next === "dismissed" || next === null) {
        setInlineBannerError(null);
      }
    });
  }, []);

  // Keep accounts in sync when changed in another surface or pulled by Chrome Sync.
  useEffect(() => {
    return onAccountsChanged((nextAccounts) => {
      const prevAccounts = accountsRef.current;
      if (areAccountsEqual(prevAccounts, nextAccounts)) {
        return;
      }

      accountsRef.current = nextAccounts;
      setAccounts(nextAccounts);
      setSelectedAccountId((prevSelected) => {
        if (nextAccounts.length === 0) return null;
        if (
          prevSelected === ALL_ACCOUNTS_FILTER ||
          nextAccounts.some((acc) => acc.id === prevSelected)
        ) {
          return prevSelected;
        }
        return nextAccounts[0]?.id ?? null;
      });

      if (nextAccounts.length === 0) {
        setLoadErrors([]);
        setLoading(false);
        setHasLoadedOnce(false);
        setView("settings");
      } else if (prevAccounts.length === 0) {
        setView("masks");
      }
    });
  }, []);

  // Keep masked email list in sync when another surface (context menu, inline helper,
  // or another open window) creates or updates a masked email in chrome.storage.local.
  useEffect(() => {
    return onMaskedEmailsCacheChanged((nextCache) => {
      const validAccountIds = new Set(accountsRef.current.map((a) => a.id));
      const filtered: Record<string, MaskedEmail[]> = {};
      for (const [accountId, list] of Object.entries(nextCache)) {
        if (validAccountIds.has(accountId)) {
          filtered[accountId] = list;
        }
      }

      const prev = masksByAccountRef.current;
      const prevKeys = Object.keys(prev);
      const nextKeys = Object.keys(filtered);
      const isSame =
        prevKeys.length === nextKeys.length &&
        nextKeys.every((key) => {
          const prevList = prev[key];
          const nextList = filtered[key];
          if (!prevList || !nextList || prevList.length !== nextList.length) return false;
          for (let i = 0; i < nextList.length; i += 1) {
            const a = prevList[i]!;
            const b = nextList[i]!;
            if (
              a.id !== b.id ||
              a.email !== b.email ||
              a.state !== b.state ||
              a.forDomain !== b.forDomain ||
              a.description !== b.description ||
              a.url !== b.url ||
              a.createdBy !== b.createdBy ||
              a.createdAt !== b.createdAt ||
              a.lastMessageAt !== b.lastMessageAt
            ) {
              return false;
            }
          }
          return true;
        });

      if (isSame) return;

      masksByAccountRef.current = filtered;
      setMasksByAccount(filtered);
    });
  }, []);

  // Sync resolved theme ("light" | "dark") to <html data-theme="...">, tracking OS changes for "system".
  useEffect(() => {
    if (settings.theme === "light" || settings.theme === "dark") {
      document.documentElement.dataset.theme = settings.theme;
      return;
    }

    const media = window.matchMedia("(prefers-color-scheme: dark)");
    const applySystemTheme = () => {
      document.documentElement.dataset.theme = media.matches ? "dark" : "light";
    };
    applySystemTheme();

    media.addEventListener("change", applySystemTheme);
    return () => {
      media.removeEventListener("change", applySystemTheme);
    };
  }, [settings.theme]);

  // Keep current site updated live as user switches or navigates tabs (essential for side panel).
  useEffect(() => {
    if (!chrome.tabs) return;

    const handleActivated = () => {
      void refreshActiveTabSite();
    };
    const handleUpdated = (
      _tabId: number,
      changeInfo: chrome.tabs.OnUpdatedInfo,
      tab: chrome.tabs.Tab,
    ) => {
      if (changeInfo.favIconUrl) {
        seedFaviconFromTab(tab.favIconUrl ? tab : { ...tab, favIconUrl: changeInfo.favIconUrl });
      }
      if (
        tab.active &&
        (changeInfo.url || changeInfo.status === "loading" || changeInfo.status === "complete")
      ) {
        applyTabSite(tab);
      }
    };
    const handleWindowFocus = (windowId: number) => {
      if (windowId !== chrome.windows?.WINDOW_ID_NONE) {
        void refreshActiveTabSite();
      }
    };

    chrome.tabs.onActivated?.addListener(handleActivated);
    chrome.tabs.onUpdated?.addListener(handleUpdated);
    chrome.windows?.onFocusChanged?.addListener(handleWindowFocus);

    return () => {
      chrome.tabs.onActivated?.removeListener(handleActivated);
      chrome.tabs.onUpdated?.removeListener(handleUpdated);
      chrome.windows?.onFocusChanged?.removeListener(handleWindowFocus);
    };
  }, [applyTabSite, refreshActiveTabSite]);

  // Global keyboard shortcuts: "/" focuses search, "Escape" closes create form or settings.
  useEffect(() => {
    function handleKeyDown(event: KeyboardEvent) {
      if (event.defaultPrevented) return;
      const target = event.target as HTMLElement | null;
      const isInput =
        target instanceof HTMLInputElement ||
        target instanceof HTMLTextAreaElement ||
        target instanceof HTMLSelectElement;

      if (view === "masks" && event.key === "/" && !isInput) {
        event.preventDefault();
        searchInputRef.current?.focus();
      } else if (event.key === "Escape") {
        if (view === "masks" && showCreateForm) {
          event.preventDefault();
          setShowCreateForm(false);
        } else if (view === "settings" && accounts.length > 0 && !isInput) {
          event.preventDefault();
          setView("masks");
        }
      }
    }

    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [view, showCreateForm, accounts.length]);

  const fetchAllMasks = useCallback(
    async (accountsToLoad: FastmailAccount[]) => {
      const requestId = ++fetchRequestIdRef.current;

      if (accountsToLoad.length === 0) {
        if (Object.keys(masksByAccountRef.current).length > 0) {
          commitMasksByAccount(() => ({}));
        }
        setLoadErrors([]);
        setLoading(false);
        setHasLoadedOnce(false);
        return;
      }

      setLoading(true);
      setLoadErrors([]);

      const results = await Promise.allSettled(
        accountsToLoad.map((account) => listMaskedEmails(account)),
      );

      if (requestId !== fetchRequestIdRef.current) {
        return;
      }

      const errors: string[] = [];
      const detectedDomains: Record<string, string> = {};
      const fetchedByAccountId: Record<string, MaskedEmail[]> = {};

      const liveAccountIds = new Set(accountsRef.current.map((a) => a.id));

      results.forEach((result, idx) => {
        const account = accountsToLoad[idx]!;
        if (result.status === "fulfilled") {
          fetchedByAccountId[account.id] = result.value;
          if (liveAccountIds.has(account.id)) {
            syncedAccountsRef.current.set(account.id, getAccountSyncSignature(account));
          }
          const recentActive = result.value.find(
            (m) => m.state !== "deleted" && m.email.includes("@"),
          );
          const fallbackAny = result.value.find((m) => m.email.includes("@"));
          const sampleEmail = recentActive?.email ?? fallbackAny?.email;
          const domain = sampleEmail?.split("@")[1];
          if (domain) {
            detectedDomains[account.id] = domain;
          }
        } else {
          const liveAccount = accountsRef.current.find((a) => a.id === account.id) ?? account;
          const reason =
            result.reason instanceof Error ? result.reason.message : String(result.reason);
          errors.push(`${liveAccount.label}: ${reason}`);
        }
      });

      commitMasksByAccount((prev) => {
        const next: Record<string, MaskedEmail[]> = {};
        for (const accountId of liveAccountIds) {
          if (Object.prototype.hasOwnProperty.call(fetchedByAccountId, accountId)) {
            next[accountId] = fetchedByAccountId[accountId]!;
          } else if (Object.prototype.hasOwnProperty.call(prev, accountId)) {
            next[accountId] = prev[accountId]!;
          }
        }
        return next;
      });

      setLoadErrors(errors);
      setLoading(false);
      setHasLoadedOnce(true);

      if (Object.keys(detectedDomains).length > 0) {
        void updateAccountMaskDomains(detectedDomains).then((updatedAccounts) => {
          if (updatedAccounts) {
            setAccounts(updatedAccounts);
          }
        });
      }
    },
    [commitMasksByAccount],
  );

  // Keyed strictly on account credentials/endpoints (never selectedAccountId or defaultMaskDomain).
  const accountsFetchKey = useMemo(
    () =>
      accounts
        .map((a) => `${a.id}:${getAccountSyncSignature(a)}`)
        .sort()
        .join("|"),
    [accounts],
  );

  useEffect(() => {
    if (!initialized) return;

    const currentAccounts = accountsRef.current;
    const liveIds = new Set(currentAccounts.map((a) => a.id));
    for (const syncedId of syncedAccountsRef.current.keys()) {
      if (!liveIds.has(syncedId)) {
        syncedAccountsRef.current.delete(syncedId);
      }
    }

    if (currentAccounts.length === 0) {
      void fetchAllMasks([]);
      return;
    }

    const accountsToSync = currentAccounts.filter(
      (account) => syncedAccountsRef.current.get(account.id) !== getAccountSyncSignature(account),
    );
    if (accountsToSync.length === 0) {
      return;
    }

    void fetchAllMasks(accountsToSync);
  }, [initialized, accountsFetchKey, fetchAllMasks]);

  async function handleSelectAccount(nextId: string) {
    setRecentlyCreated(null);
    setSelectedAccountId(nextId);
    await saveSelectedAccountId(nextId);
  }

  async function handleUpdateSettings(patch: Partial<ExtensionSettings>) {
    const next = await updateSettings(patch);
    setSettings(next);
  }

  function handleApplyStorageData(
    next: StorageData,
    options?: { navigateToMasks?: boolean; needsInlinePermission?: boolean },
  ) {
    accountsRef.current = next.accounts;
    setAccounts(next.accounts);
    setSelectedAccountId(next.selectedAccountId);
    setSettings(next.settings);

    if (options?.needsInlinePermission) {
      setInlineHelperPrompt("permission");
      setInlineBannerError(null);
    } else if (next.settings.inlineEmailHelper) {
      setInlineHelperPrompt("dismissed");
      setInlineBannerError(null);
    } else {
      void loadInlineHelperPromptState().then((promptState) => {
        setInlineHelperPrompt(promptState);
      });
    }

    if (next.accounts.length === 0) {
      setLoadErrors([]);
      setLoading(false);
      setHasLoadedOnce(false);
      setView("settings");
    } else if (options?.navigateToMasks) {
      setView("masks");
    }
  }

  function handleDismissInlineBanner() {
    setInlineBannerError(null);
    setInlineHelperPrompt("dismissed");
    void saveInlineHelperPromptState("dismissed");
  }

  async function handleEnableInlineFromBanner() {
    setInlineBannerError(null);
    setInlineBannerBusy(true);
    try {
      const granted = await requestInlineHostPermission();
      if (!granted) {
        setInlineBannerError(t("siteAccessNotGranted"));
        return;
      }
      const next = await updateSettings({ inlineEmailHelper: true });
      setSettings(next);
      setInlineHelperPrompt("dismissed");
      await syncInlineContentScript(true);
      void injectInlineHelperIntoActiveTab();
    } finally {
      setInlineBannerBusy(false);
    }
  }

  async function handleSwitchDisplayMode(nextMode: DisplayMode) {
    setSettings((prev) => ({ ...prev, displayMode: nextMode }));
    const savePromise = updateSettings({ displayMode: nextMode });
    const windowId = currentWindowIdRef.current;
    const hasFirefoxSidebar = Boolean(getSidebarAction());

    if (nextMode === "sidepanel") {
      let openPromise: Promise<void> | null = null;
      if (surface === "popup") {
        if (hasFirefoxSidebar) {
          openPromise = openFirefoxSidebarSync();
        } else if (!isFirefox() && windowId !== undefined) {
          openPromise = openChromeSidePanelSync(windowId);
        }
      }

      const setPopupPromise =
        chrome.action?.setPopup?.({ popup: "" })?.catch(() => {}) ?? Promise.resolve();
      const setBehaviorPromise = !isFirefox()
        ? setChromeSidePanelBehavior(true).catch(() => {})
        : Promise.resolve();

      if (openPromise) {
        try {
          await Promise.all([openPromise, savePromise, setPopupPromise, setBehaviorPromise]);
          window.close();
          return;
        } catch {
          // Fall through to status notice if opening the side panel failed.
        }
      }

      const next = await savePromise;
      await Promise.all([setPopupPromise, setBehaviorPromise]);
      setSettings(next);
      setStatusNotice(t("statusSidePanelEnabled"));
    } else {
      if (hasFirefoxSidebar) {
        const openPromise = surface === "sidepanel" ? openActionPopupSync() : null;
        const setPopupPromise =
          chrome.action?.setPopup?.({ popup: "popup.html" })?.catch(() => {}) ?? Promise.resolve();

        if (openPromise) {
          try {
            await Promise.all([openPromise, savePromise, setPopupPromise]);
            void closeFirefoxSidebarSync()?.catch(() => {});
            return;
          } catch {
            // Expected on Firefox when switching from popup: "" because setPopup is async.
          }
        }

        const next = await savePromise;
        await setPopupPromise;
        setSettings(next);
        setStatusNotice(t("statusFloatingPopupEnabled"));
        return;
      }

      const setBehaviorPromise = !isFirefox()
        ? setChromeSidePanelBehavior(false).catch(() => {})
        : Promise.resolve();
      const setPopupPromise =
        chrome.action?.setPopup?.({ popup: "popup.html" })?.catch(() => {}) ?? Promise.resolve();

      const openPromise = surface === "sidepanel" ? openActionPopupSync(windowId) : null;

      if (openPromise) {
        try {
          await Promise.all([openPromise, savePromise, setBehaviorPromise, setPopupPromise]);
          window.close();
          return;
        } catch {
          // Fallback notice when openPopup isn't supported or rejects in this browser.
        }
      }

      const next = await savePromise;
      await Promise.all([setBehaviorPromise, setPopupPromise]);
      setSettings(next);
      setStatusNotice(t("statusFloatingPopupEnabled"));
    }
  }

  async function handleAddAccount(account: Omit<FastmailAccount, "id" | "addedAt">) {
    const wasEmpty = accountsRef.current.length === 0;
    const next = await addAccount(account);
    if (
      next.selectedAccountId &&
      !Object.prototype.hasOwnProperty.call(masksByAccountRef.current, next.selectedAccountId)
    ) {
      setHasLoadedOnce(false);
      setLoading(true);
    }
    accountsRef.current = next.accounts;
    setAccounts(next.accounts);
    setSelectedAccountId(next.selectedAccountId);
    if (wasEmpty) {
      if (!next.settings.inlineEmailHelper) {
        setInlineHelperPrompt((prev) =>
          prev === "dismissed" || prev === "permission" ? prev : "onboarding",
        );
      }
      setView("masks");
    }
  }

  async function handleRenameAccount(accountId: string, label: string) {
    const next = await renameAccount(accountId, label);
    setAccounts(next.accounts);
  }

  async function handleReorderAccounts(fromIndex: number, toIndex: number) {
    const next = await reorderAccounts(fromIndex, toIndex);
    setAccounts(next.accounts);
  }

  async function handleRemoveAccount(accountId: string) {
    const next = await removeAccount(accountId);
    syncedAccountsRef.current.delete(accountId);
    accountsRef.current = next.accounts;
    setAccounts(next.accounts);
    setSelectedAccountId(next.selectedAccountId);
    // `removeAccount` already prunes `maskedEmailsCache` in storage; avoid a duplicate write.
    if (Object.prototype.hasOwnProperty.call(masksByAccountRef.current, accountId)) {
      const updated = { ...masksByAccountRef.current };
      delete updated[accountId];
      masksByAccountRef.current = updated;
      setMasksByAccount(updated);
    }
    if (next.accounts.length === 0) {
      setLoadErrors([]);
      setLoading(false);
      setHasLoadedOnce(false);
      setView("settings");
    }
  }

  async function handleCreateMask(accountId: string, input: CreateMaskedEmailInput) {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error(t("errorSelectedAccountMissing"));
    }

    const created = await createMaskedEmail(account, input);
    const createdDomain = created.email.split("@")[1];
    if (createdDomain && createdDomain !== account.defaultMaskDomain) {
      void updateAccountMaskDomains({ [account.id]: createdDomain }).then((updatedAccounts) => {
        if (updatedAccounts) {
          setAccounts(updatedAccounts);
        }
      });
    }

    commitMasksByAccount((prev) => ({
      ...prev,
      [account.id]: [created, ...(prev[account.id] ?? [])],
    }));
    markNewlyAdded(`${account.id}:${created.id}`);

    const isVisibleInCurrentFilter =
      selectedAccountId === ALL_ACCOUNTS_FILTER || selectedAccountId === account.id;
    if (!isVisibleInCurrentFilter) {
      await handleSelectAccount(account.id);
    }

    setShowCreateForm(false);
    setRecentlyCreated({ email: created.email, accountLabel: account.label });
    copyToClipboard(created.email);
  }

  const handleUpdateMask = useCallback(
    async (accountId: string, maskId: string, patch: UpdateMaskedEmailInput) => {
      const account = accountsRef.current.find((a) => a.id === accountId);
      if (!account) throw new Error(t("errorAccountNotFound"));

      const key = `${accountId}:${maskId}`;
      const isStateToggle = patch.state === "enabled" || patch.state === "disabled";
      const previousMask = masksByAccountRef.current[accountId]?.find((m) => m.id === maskId);

      if (isStateToggle && previousMask) {
        const nextState = patch.state!;
        const currentFilter = stateFilterRef.current;
        const isLeaving =
          (currentFilter === "active" && nextState === "disabled") ||
          (currentFilter === "disabled" && nextState === "enabled");

        commitMasksByAccount((prev) => {
          const list = prev[accountId];
          if (!list) return prev;
          return {
            ...prev,
            [accountId]: list.map((m) =>
              m.id === maskId ? { ...m, state: nextState } : m,
            ),
          };
        });

        if (isLeaving) {
          scheduleLingerKey(key);
        } else {
          clearLingerKey(key);
        }

        try {
          await updateMaskedEmail(account, maskId, patch);
        } catch (err) {
          clearLingerKey(key);
          commitMasksByAccount((prev) => {
            const list = prev[accountId];
            if (!list) return prev;
            return {
              ...prev,
              [accountId]: list.map((m) =>
                m.id === maskId ? { ...m, state: previousMask.state } : m,
              ),
            };
          });
          throw err;
        }
        return;
      }

      await updateMaskedEmail(account, maskId, patch);
      if (patch.state !== undefined) {
        clearLingerKey(key);
      }
      commitMasksByAccount((prev) => {
        const list = prev[accountId];
        if (!list) return prev;
        return {
          ...prev,
          [accountId]: list.map((m) =>
            m.id === maskId
              ? {
                  ...m,
                  state: patch.state ?? m.state,
                  forDomain: patch.forDomain !== undefined ? patch.forDomain.trim() : m.forDomain,
                  description:
                    patch.description !== undefined ? patch.description.trim() : m.description,
                }
              : m,
          ),
        };
      });
    },
    [commitMasksByAccount, scheduleLingerKey, clearLingerKey],
  );

  const handleDestroyMask = useCallback(
    async (accountId: string, maskId: string) => {
      const account = accountsRef.current.find((a) => a.id === accountId);
      if (!account) throw new Error(t("errorAccountNotFound"));

      await destroyMaskedEmail(account, maskId);
      clearLingerKey(`${accountId}:${maskId}`);
      commitMasksByAccount((prev) => {
        const list = prev[accountId];
        if (!list) return prev;
        return {
          ...prev,
          [accountId]: list.filter((m) => m.id !== maskId),
        };
      });
    },
    [commitMasksByAccount, clearLingerKey],
  );

  const visibleMasks = useMemo<PreparedMask[]>(() => {
    if (accounts.length === 0) return [];

    if (selectedAccountId === ALL_ACCOUNTS_FILTER) {
      const combined: PreparedMask[] = [];
      for (const account of accounts) {
        const list = masksByAccount[account.id] ?? [];
        for (const mask of list) {
          combined.push(prepareMask(mask, account));
        }
      }
      combined.sort((a, b) => compareCreatedAtDesc(a.mask, b.mask));
      return combined;
    }

    const activeAccount = accounts.find((a) => a.id === selectedAccountId) ?? accounts[0]!;
    const list = masksByAccount[activeAccount.id] ?? [];
    const enriched = list.map((mask) => prepareMask(mask, activeAccount));
    enriched.sort((a, b) => compareCreatedAtDesc(a.mask, b.mask));
    return enriched;
  }, [accounts, masksByAccount, selectedAccountId]);

  const stateCounts = useMemo(() => {
    let active = 0;
    let disabled = 0;
    let deleted = 0;
    for (const entry of visibleMasks) {
      const state = entry.mask.state;
      if (state === "enabled" || state === "pending") active += 1;
      else if (state === "disabled") disabled += 1;
      else if (state === "deleted") deleted += 1;
    }
    return { active, disabled, deleted, all: visibleMasks.length };
  }, [visibleMasks]);

  const filteredMasks = useMemo(() => {
    const trimmed = searchQuery.trim();
    const tokens = trimmed ? trimmed.toLowerCase().split(/\s+/).filter(Boolean) : [];
    const hasQuery = tokens.length > 0;

    return visibleMasks.filter((entry) => {
      const key = `${entry.mask.accountId}:${entry.mask.id}`;
      const isLingering = lingeringStates.has(key);
      const state = entry.mask.state;
      if (!isLingering) {
        if (stateFilter === "active" && state !== "enabled" && state !== "pending") {
          return false;
        }
        if (stateFilter === "disabled" && state !== "disabled") return false;
        if (stateFilter === "deleted" && state !== "deleted") return false;
      }
      if (!hasQuery) return true;
      for (let i = 0; i < tokens.length; i += 1) {
        if (!entry.searchHaystack.includes(tokens[i]!)) {
          return false;
        }
      }
      return true;
    });
  }, [visibleMasks, stateFilter, searchQuery, lingeringStates]);

  const crossTabSearchMatchCount = useMemo(() => {
    const trimmed = searchQuery.trim();
    if (!trimmed || stateFilter === "all" || filteredMasks.length > 0) {
      return 0;
    }
    const tokens = trimmed.toLowerCase().split(/\s+/).filter(Boolean);
    let count = 0;
    for (const entry of visibleMasks) {
      let matches = true;
      for (let i = 0; i < tokens.length; i += 1) {
        if (!entry.searchHaystack.includes(tokens[i]!)) {
          matches = false;
          break;
        }
      }
      if (matches) {
        count += 1;
      }
    }
    return count;
  }, [visibleMasks, stateFilter, searchQuery, filteredMasks.length]);

  const currentSiteMasks = useMemo(() => {
    if (!currentSite || searchQuery.trim() || showCreateForm) return [];
    return filteredMasks.filter((entry) =>
      entry.resolvedDomain ? matchesDomain(entry.resolvedDomain.domain, currentSite.domain) : false,
    );
  }, [currentSite, searchQuery, showCreateForm, filteredMasks]);

  const currentSiteIdSet = useMemo(
    () => new Set(currentSiteMasks.map((entry) => `${entry.mask.accountId}:${entry.mask.id}`)),
    [currentSiteMasks],
  );

  const remainingMasks = useMemo(
    () =>
      currentSiteIdSet.size === 0
        ? filteredMasks
        : filteredMasks.filter(
            (entry) => !currentSiteIdSet.has(`${entry.mask.accountId}:${entry.mask.id}`),
          ),
    [filteredMasks, currentSiteIdSet],
  );

  useEffect(() => {
    setVisibleLimit(PAGE_SIZE);
  }, [searchQuery, stateFilter, selectedAccountId]);

  useEffect(() => {
    clearAllLingering();
  }, [stateFilter, selectedAccountId, clearAllLingering]);

  const displayedRemainingMasks = useMemo(
    () =>
      remainingMasks.length <= visibleLimit
        ? remainingMasks
        : remainingMasks.slice(0, visibleLimit),
    [remainingMasks, visibleLimit],
  );

  const hiddenRemainingCount = Math.max(0, remainingMasks.length - displayedRemainingMasks.length);

  useEffect(() => {
    if (hiddenRemainingCount === 0 || typeof IntersectionObserver === "undefined") {
      return;
    }
    const sentinel = loadMoreSentinelRef.current;
    if (!sentinel) return;

    const observer = new IntersectionObserver(
      (entries) => {
        if (entries.some((entry) => entry.isIntersecting)) {
          setVisibleLimit((prev) => prev + PAGE_SIZE);
        }
      },
      {
        root: contentRef.current,
        rootMargin: "240px 0px",
      },
    );

    observer.observe(sentinel);
    return () => observer.disconnect();
  }, [hiddenRemainingCount, visibleLimit]);

  const showUnmatchedCurrentSitePrompt = Boolean(
    currentSite &&
      !searchQuery.trim() &&
      !showCreateForm &&
      currentSiteMasks.length === 0 &&
      (stateFilter === "active" || stateFilter === "all"),
  );

  const showAccountBadge = selectedAccountId === ALL_ACCOUNTS_FILTER && accounts.length > 1;
  const defaultCreateAccountId =
    selectedAccountId && selectedAccountId !== ALL_ACCOUNTS_FILTER
      ? selectedAccountId
      : (accounts[0]?.id ?? "");

  if (!initialized) {
    return (
      <div className="app">
        <div className="empty-state">{t("loading")}</div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {copiedEmail ? t("copiedAddressAnnouncement", [copiedEmail]) : ""}
      </div>

      <header className="header">
        <h1 className="brand">
          <img
            src="./icons/icon-mask-64.png"
            alt=""
            width={22}
            height={22}
            className="brand-icon"
          />
          <span>Masquerade</span>
        </h1>

        <div className="header-controls">
          {accounts.length > 0 && view === "masks" && (
            <>
              <select
                className="account-select"
                aria-label={t("filterByAccountAria")}
                value={selectedAccountId ?? accounts[0]!.id}
                onChange={(e) => void handleSelectAccount(e.target.value)}
              >
                {accounts.length > 1 && (
                  <option value={ALL_ACCOUNTS_FILTER}>
                    {t("allAccountsOption", [String(accounts.length)])}
                  </option>
                )}
                {accounts.map((acc) => (
                  <option key={acc.id} value={acc.id}>
                    {acc.label}
                  </option>
                ))}
              </select>

              <button
                type="button"
                className="icon-btn"
                title={t("refreshMaskedEmails")}
                aria-label={loading ? t("refreshingMaskedEmails") : t("refreshMaskedEmails")}
                aria-busy={loading}
                onClick={() => void fetchAllMasks(accountsRef.current)}
                disabled={loading}
              >
                <RefreshIcon className={loading ? "is-spinning" : undefined} />
              </button>
            </>
          )}

          <button
            type="button"
            className="icon-btn"
            title={
              settings.displayMode === "sidepanel"
                ? t("switchToFloatingPopup")
                : t("dockToSidePanel")
            }
            aria-label={
              settings.displayMode === "sidepanel"
                ? t("switchToFloatingPopup")
                : t("dockToSidePanel")
            }
            onClick={() =>
              void handleSwitchDisplayMode(
                settings.displayMode === "sidepanel" ? "popup" : "sidepanel",
              )
            }
          >
            {settings.displayMode === "sidepanel" ? <PopupWindowIcon /> : <SidePanelIcon />}
          </button>

          {accounts.length > 0 && (
            <button
              type="button"
              className={`icon-btn${view === "settings" ? " active" : ""}`}
              title={t("settingsAndAccountsTooltip")}
              aria-label={t("settings")}
              aria-pressed={view === "settings"}
              onClick={() => setView((v) => (v === "settings" ? "masks" : "settings"))}
            >
              <SettingsIcon />
            </button>
          )}
        </div>
      </header>

      <main className="content" ref={contentRef}>
        {inlineHelperPrompt === "permission" && !settings.inlineEmailHelper && (
          <div className="banner info banner-action" role="status">
            <div className="banner-body">
              <span>{t("backupImportInlinePermissionBanner")}</span>
              {inlineBannerError && <span className="banner-note">{inlineBannerError}</span>}
            </div>
            <div className="mask-actions-right">
              <button
                type="button"
                className="btn-secondary banner-action-btn"
                disabled={inlineBannerBusy}
                onClick={() => void handleEnableInlineFromBanner()}
              >
                {t("enableInlineHelperButton")}
              </button>
              <button
                type="button"
                className="btn-ghost"
                onClick={handleDismissInlineBanner}
                aria-label={t("dismiss")}
              >
                <CloseIcon size={14} />
              </button>
            </div>
          </div>
        )}

        {(inlineHelperPrompt === null || inlineHelperPrompt === "onboarding") &&
          view === "masks" &&
          accounts.length > 0 &&
          !settings.inlineEmailHelper && (
            <div className="banner info banner-prompt" role="status">
              <div className="banner-body">
                <span className="banner-title">{t("inlineAutofillBannerTitle")}</span>
                <span className="banner-desc">{t("inlineAutofillBannerBody")}</span>
                {inlineBannerError && <span className="banner-note">{inlineBannerError}</span>}
              </div>
              <div className="banner-prompt-actions">
                <button
                  type="button"
                  className="btn-primary banner-action-btn"
                  disabled={inlineBannerBusy}
                  onClick={() => void handleEnableInlineFromBanner()}
                >
                  {t("enable")}
                </button>
                <button
                  type="button"
                  className="btn-ghost banner-action-btn"
                  disabled={inlineBannerBusy}
                  onClick={handleDismissInlineBanner}
                >
                  {t("notNow")}
                </button>
              </div>
            </div>
          )}

        {statusNotice && (
          <div className="banner info" role="status">
            <span>{statusNotice}</span>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setStatusNotice(null)}
              aria-label={t("dismiss")}
            >
              <CloseIcon size={14} />
            </button>
          </div>
        )}

        {view === "settings" ? (
          <AccountsView
            accounts={accounts}
            selectedAccountId={selectedAccountId}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
            onApplyStorageData={handleApplyStorageData}
            onSwitchDisplayMode={handleSwitchDisplayMode}
            onAddAccount={handleAddAccount}
            onRenameAccount={handleRenameAccount}
            onReorderAccounts={handleReorderAccounts}
            onRemoveAccount={handleRemoveAccount}
            onBack={() => setView("masks")}
          />
        ) : (
          <>
            {recentlyCreated && (
              <div
                className="banner success"
                role="status"
                onMouseEnter={() => {
                  recentlyCreatedHoveredRef.current = true;
                  pauseRecentlyCreatedDismiss();
                }}
                onMouseLeave={() => {
                  recentlyCreatedHoveredRef.current = false;
                  scheduleRecentlyCreatedDismiss();
                }}
                onFocus={() => {
                  recentlyCreatedFocusedRef.current = true;
                  pauseRecentlyCreatedDismiss();
                }}
                onBlur={(e) => {
                  if (e.currentTarget.contains(e.relatedTarget as Node | null)) {
                    return;
                  }
                  recentlyCreatedFocusedRef.current = false;
                  scheduleRecentlyCreatedDismiss();
                }}
              >
                <div className="banner-body">
                  <span>{t("createdAndCopiedBanner", [recentlyCreated.accountLabel])}</span>
                  <span className="banner-mono">{recentlyCreated.email}</span>
                </div>
                <div className="mask-actions-right">
                  <button
                    type="button"
                    className={`copy-chip${copiedEmail === recentlyCreated.email ? " copied" : ""}`}
                    onClick={() => copyToClipboard(recentlyCreated.email)}
                  >
                    {copiedEmail === recentlyCreated.email ? (
                      <CheckIcon size={13} />
                    ) : (
                      <CopyIcon size={13} />
                    )}
                    <span>{copiedEmail === recentlyCreated.email ? t("copied") : t("copy")}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setRecentlyCreated(null)}
                    aria-label={t("dismiss")}
                  >
                    <CloseIcon size={14} />
                  </button>
                </div>
              </div>
            )}

            {loadErrors.length > 0 && (
              <div className="banner error" role="alert">
                <div className="banner-body">
                  {loadErrors.map((err, idx) => (
                    <span key={idx}>{err}</span>
                  ))}
                </div>
                <div className="banner-actions">
                  <button
                    type="button"
                    className="btn-secondary banner-btn"
                    onClick={() => void fetchAllMasks(accountsRef.current)}
                    disabled={loading}
                  >
                    {t("retry")}
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setView("settings")}
                  >
                    {t("settings")}
                  </button>
                </div>
              </div>
            )}

            {showCreateForm ? (
              <CreateMaskForm
                accounts={accounts}
                defaultAccountId={defaultCreateAccountId}
                defaultForDomain={currentSite?.origin ?? ""}
                defaultDescription={currentSite ? suggestDescriptionForDomain(currentSite.domain) : ""}
                autoPrefixAddresses={settings.autoPrefixAddresses}
                onCreate={handleCreateMask}
                onCancel={() => setShowCreateForm(false)}
              />
            ) : (
              <div className="toolbar">
                <div className="search-row">
                  <input
                    ref={searchInputRef}
                    className="search-input"
                    type="search"
                    aria-label={t("searchMaskedEmailsAria")}
                    placeholder={t("searchPlaceholder")}
                    value={searchQuery}
                    onChange={(e) => {
                      setSearchQuery(e.target.value);
                      setRecentlyCreated(null);
                    }}
                  />
                  <button
                    type="button"
                    className={showUnmatchedCurrentSitePrompt ? "btn-secondary" : "btn-primary"}
                    onClick={() => {
                      setRecentlyCreated(null);
                      setShowCreateForm(true);
                    }}
                  >
                    {t("newMaskButton")}
                  </button>
                </div>

                <div className="filter-pills" role="group" aria-label={t("filterByStateAria")}>
                  {(
                    [
                      ["active", t("filterActiveCount", [String(stateCounts.active)])],
                      ["disabled", t("filterDisabledCount", [String(stateCounts.disabled)])],
                      ["deleted", t("filterDeletedCount", [String(stateCounts.deleted)])],
                      ["all", t("filterAllCount", [String(stateCounts.all)])],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={stateFilter === value}
                      className={`pill${stateFilter === value ? " active" : ""}`}
                      onClick={() => {
                        setStateFilter(value);
                        setRecentlyCreated(null);
                      }}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {currentSite && !searchQuery.trim() && !showCreateForm && (
              currentSiteMasks.length > 0 ? (
                <section
                  className="site-section"
                  aria-label={t("maskedEmailsForSiteAria", [currentSite.domain])}
                >
                  <div className="mask-list">
                    {currentSiteMasks.map((entry) => {
                      const maskKey = `${entry.mask.accountId}:${entry.mask.id}`;
                      return (
                        <MaskItem
                          key={maskKey}
                          mask={entry.mask}
                          resolvedDomain={entry.resolvedDomain}
                          highlighted
                          lingerState={lingeringStates.get(maskKey)}
                          entering={newlyAddedKeys.has(maskKey)}
                          showAccountBadge={showAccountBadge}
                          remoteFaviconFallback={settings.remoteFaviconFallback}
                          isCopied={copiedEmail === entry.mask.email}
                          onCopy={copyToClipboard}
                          onUpdate={handleUpdateMask}
                          onDestroy={handleDestroyMask}
                        />
                      );
                    })}
                  </div>
                </section>
              ) : showUnmatchedCurrentSitePrompt ? (
                <section
                  className="card-highlight"
                  aria-label={t("createMaskForSiteAria", [currentSite.domain])}
                >
                  <div className="current-site-empty">
                    <div className="current-site-empty-row">
                      <SiteIcon
                        domain={currentSite.domain}
                        fallbackLabel={currentSite.domain}
                        remoteFallbackEnabled={settings.remoteFaviconFallback}
                      />
                      <div className="current-site-empty-text">
                        {renderLocalizedSlots("noMaskForSite", [
                          <strong>{currentSite.domain}</strong>,
                        ])}
                      </div>
                    </div>
                    <button
                      type="button"
                      className="btn-primary site-create-btn"
                      title={t("createForSite", [currentSite.domain])}
                      onClick={() => {
                        setRecentlyCreated(null);
                        setShowCreateForm(true);
                      }}
                    >
                      <span className="site-create-btn-label">
                        {t("createForSite", [currentSite.domain])}
                      </span>
                    </button>
                  </div>
                </section>
              ) : null
            )}

            {visibleMasks.length === 0 && loading && !hasLoadedOnce ? (
              <div className="mask-list" role="status" aria-label={t("loadingMaskedEmailsAria")}>
                {[0, 1, 2].map((idx) => (
                  <div key={idx} className="mask-card skeleton-card" aria-hidden="true">
                    <div className="mask-header">
                      <div className="skeleton-block skeleton-icon" />
                      <div className="mask-heading">
                        <div className="skeleton-block skeleton-title" />
                        <div className="skeleton-block skeleton-subtitle" />
                      </div>
                    </div>
                    <div className="skeleton-block skeleton-address" />
                    <div className="mask-actions">
                      <div className="skeleton-block skeleton-date" />
                      <div className="skeleton-block skeleton-actions" />
                    </div>
                  </div>
                ))}
              </div>
            ) : remainingMasks.length > 0 ? (
              <>
                <div className="mask-list">
                  {displayedRemainingMasks.map((entry) => {
                    const maskKey = `${entry.mask.accountId}:${entry.mask.id}`;
                    return (
                      <MaskItem
                        key={maskKey}
                        mask={entry.mask}
                        resolvedDomain={entry.resolvedDomain}
                        lingerState={lingeringStates.get(maskKey)}
                        entering={newlyAddedKeys.has(maskKey)}
                        showAccountBadge={showAccountBadge}
                        remoteFaviconFallback={settings.remoteFaviconFallback}
                        isCopied={copiedEmail === entry.mask.email}
                        onCopy={copyToClipboard}
                        onUpdate={handleUpdateMask}
                        onDestroy={handleDestroyMask}
                      />
                    );
                  })}
                </div>
                {hiddenRemainingCount > 0 && (
                  <div ref={loadMoreSentinelRef} className="load-more-row">
                    <button
                      type="button"
                      className="btn-secondary"
                      onClick={() => setVisibleLimit((prev) => prev + PAGE_SIZE)}
                    >
                      {t("showMoreRemaining", [String(hiddenRemainingCount)])}
                    </button>
                  </div>
                )}
              </>
            ) : currentSiteMasks.length === 0 ? (
              <div className="empty-state">
                {searchQuery.trim() ? (
                  <>
                    <div>{t("emptySearchResults", [searchQuery.trim()])}</div>
                    {crossTabSearchMatchCount > 0 && (
                      <button
                        type="button"
                        className="btn-secondary"
                        onClick={() => {
                          setRecentlyCreated(null);
                          setStateFilter("all");
                        }}
                      >
                        {crossTabSearchMatchCount === 1
                          ? t("searchMatchesInOtherTabsOne")
                          : t("searchMatchesInOtherTabs", [String(crossTabSearchMatchCount)])}
                      </button>
                    )}
                  </>
                ) : stateFilter === "active" ? (
                  t("emptyMasksActive")
                ) : stateFilter === "disabled" ? (
                  t("emptyMasksDisabled")
                ) : stateFilter === "deleted" ? (
                  t("emptyMasksDeleted")
                ) : (
                  t("emptyMasksAll")
                )}
              </div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
