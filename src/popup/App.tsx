import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  extractTabSiteInfo,
  matchesDomain,
  matchesSearchQuery,
  type TabSiteInfo,
} from "../lib/domain";
import {
  createMaskedEmail,
  destroyMaskedEmail,
  listMaskedEmails,
  updateMaskedEmail,
} from "../lib/fastmail";
import { resolveMaskDomain, suggestDescriptionForDomain } from "../lib/serviceDomains";
import {
  ALL_ACCOUNTS_FILTER,
  DEFAULT_SETTINGS,
  addAccount,
  loadMaskedEmailsCache,
  loadStorage,
  onSettingsChanged,
  removeAccount,
  renameAccount,
  reorderAccounts,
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
import { SiteIcon } from "./components/SiteIcon";

type ViewMode = "masks" | "settings";
type StateFilter = "active" | "disabled" | "deleted" | "all";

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
  const [showCreateForm, setShowCreateForm] = useState(false);
  const [recentlyCreated, setRecentlyCreated] = useState<{
    email: string;
    accountLabel: string;
  } | null>(null);
  const [statusNotice, setStatusNotice] = useState<string | null>(null);
  const [copiedEmail, setCopiedEmail] = useState<string | null>(null);

  const searchInputRef = useRef<HTMLInputElement>(null);
  const copyTimerRef = useRef<number | null>(null);
  const accountsRef = useRef<FastmailAccount[]>(accounts);
  accountsRef.current = accounts;
  const masksByAccountRef = useRef<Record<string, MaskedEmail[]>>({});
  const fetchRequestIdRef = useRef(0);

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

  useEffect(() => {
    return () => {
      fetchRequestIdRef.current += 1;
      if (copyTimerRef.current !== null) {
        window.clearTimeout(copyTimerRef.current);
      }
    };
  }, []);

  const refreshActiveTabSite = useCallback(async () => {
    try {
      const tabs = await chrome.tabs.query({ active: true, lastFocusedWindow: true });
      setCurrentSite(extractTabSiteInfo(tabs[0]?.url));
    } catch {
      setCurrentSite(null);
    }
  }, []);

  // Load accounts, cached masks, settings, and active tab in parallel on mount.
  useEffect(() => {
    let cancelled = false;

    async function bootstrap() {
      const [storage, cachedMasks, tabs] = await Promise.all([
        loadStorage(),
        loadMaskedEmailsCache(),
        chrome.tabs
          .query({ active: true, lastFocusedWindow: true })
          .catch(() => [] as chrome.tabs.Tab[]),
      ]);
      if (cancelled) return;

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
      setCurrentSite(extractTabSiteInfo(tabs[0]?.url));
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
    return onSettingsChanged((next) => setSettings(next));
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
      if (tab.active && (changeInfo.url || changeInfo.status === "complete")) {
        void refreshActiveTabSite();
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
  }, [refreshActiveTabSite]);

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

      results.forEach((result, idx) => {
        const account = accountsToLoad[idx]!;
        if (result.status === "fulfilled") {
          fetchedByAccountId[account.id] = result.value;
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

      const liveAccountIds = new Set(accountsRef.current.map((a) => a.id));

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
        .map((a) => `${a.id}:${a.apiToken}:${a.apiUrl}`)
        .sort()
        .join("|"),
    [accounts],
  );

  useEffect(() => {
    if (!initialized) return;
    void fetchAllMasks(accountsRef.current);
  }, [initialized, accountsFetchKey, fetchAllMasks]);

  async function handleSelectAccount(nextId: string) {
    setSelectedAccountId(nextId);
    await saveSelectedAccountId(nextId);
  }

  async function handleUpdateSettings(patch: Partial<ExtensionSettings>) {
    const next = await updateSettings(patch);
    setSettings(next);
  }

  async function handleSwitchDisplayMode(nextMode: DisplayMode) {
    const next = await updateSettings({ displayMode: nextMode });
    setSettings(next);

    if (nextMode === "sidepanel") {
      try {
        await chrome.action.setPopup({ popup: "" });
        if (chrome.sidePanel?.setPanelBehavior) {
          await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: true });
        }
        if (surface === "popup" && chrome.sidePanel?.open) {
          const currentWindow = await chrome.windows.getCurrent();
          if (currentWindow.id !== undefined) {
            await chrome.sidePanel.open({ windowId: currentWindow.id });
            window.close();
            return;
          }
        }
      } catch {
        // Mode is still persisted for the next toolbar click.
      }
      setStatusNotice("Side panel mode enabled.");
    } else {
      try {
        if (chrome.sidePanel?.setPanelBehavior) {
          await chrome.sidePanel.setPanelBehavior({ openPanelOnActionClick: false });
        }
        await chrome.action.setPopup({ popup: "popup.html" });
        if (surface === "sidepanel" && typeof chrome.action?.openPopup === "function") {
          await chrome.action.openPopup();
          window.close();
          return;
        }
      } catch {
        // Fallback notice when openPopup isn't supported in the browser.
      }
      setStatusNotice("Floating popup mode enabled — click the toolbar icon to open as a popup.");
    }
  }

  async function handleAddAccount(account: Omit<FastmailAccount, "id" | "addedAt">) {
    const next = await addAccount(account);
    if (
      next.selectedAccountId &&
      !Object.prototype.hasOwnProperty.call(masksByAccountRef.current, next.selectedAccountId)
    ) {
      setHasLoadedOnce(false);
      setLoading(true);
    }
    setAccounts(next.accounts);
    setSelectedAccountId(next.selectedAccountId);
    setView("masks");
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
    setAccounts(next.accounts);
    setSelectedAccountId(next.selectedAccountId);
    commitMasksByAccount((prev) => {
      if (!Object.prototype.hasOwnProperty.call(prev, accountId)) return prev;
      const updated = { ...prev };
      delete updated[accountId];
      return updated;
    });
    if (next.accounts.length === 0) {
      setHasLoadedOnce(false);
      setView("settings");
    }
  }

  async function handleCreateMask(accountId: string, input: CreateMaskedEmailInput) {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) {
      throw new Error("Selected account no longer exists.");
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

    const isVisibleInCurrentFilter =
      selectedAccountId === ALL_ACCOUNTS_FILTER || selectedAccountId === account.id;
    if (!isVisibleInCurrentFilter) {
      await handleSelectAccount(account.id);
    }

    setShowCreateForm(false);
    setRecentlyCreated({ email: created.email, accountLabel: account.label });
    copyToClipboard(created.email);
  }

  async function handleUpdateMask(
    accountId: string,
    maskId: string,
    patch: UpdateMaskedEmailInput,
  ) {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) throw new Error("Account not found.");

    await updateMaskedEmail(account, maskId, patch);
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
  }

  async function handleDestroyMask(accountId: string, maskId: string) {
    const account = accounts.find((a) => a.id === accountId);
    if (!account) throw new Error("Account not found.");

    await destroyMaskedEmail(account, maskId);
    commitMasksByAccount((prev) => {
      const list = prev[accountId];
      if (!list) return prev;
      return {
        ...prev,
        [accountId]: list.filter((m) => m.id !== maskId),
      };
    });
  }

  const visibleMasks = useMemo<MaskedEmailWithAccount[]>(() => {
    if (accounts.length === 0) return [];

    if (selectedAccountId === ALL_ACCOUNTS_FILTER) {
      const combined: MaskedEmailWithAccount[] = [];
      for (const account of accounts) {
        const list = masksByAccount[account.id] ?? [];
        for (const mask of list) {
          combined.push({
            ...mask,
            accountId: account.id,
            accountLabel: account.label,
            accountUsername: account.username,
          });
        }
      }
      combined.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
      return combined;
    }

    const activeAccount = accounts.find((a) => a.id === selectedAccountId) ?? accounts[0]!;
    const list = masksByAccount[activeAccount.id] ?? [];
    const enriched = list.map<MaskedEmailWithAccount>((mask) => ({
      ...mask,
      accountId: activeAccount.id,
      accountLabel: activeAccount.label,
      accountUsername: activeAccount.username,
    }));
    enriched.sort((a, b) => b.createdAt.localeCompare(a.createdAt));
    return enriched;
  }, [accounts, masksByAccount, selectedAccountId]);

  const stateCounts = useMemo(() => {
    let active = 0;
    let disabled = 0;
    let deleted = 0;
    for (const m of visibleMasks) {
      if (m.state === "enabled" || m.state === "pending") active += 1;
      else if (m.state === "disabled") disabled += 1;
      else if (m.state === "deleted") deleted += 1;
    }
    return { active, disabled, deleted, all: visibleMasks.length };
  }, [visibleMasks]);

  const filteredMasks = useMemo(() => {
    return visibleMasks.filter((mask) => {
      if (stateFilter === "active" && mask.state !== "enabled" && mask.state !== "pending") {
        return false;
      }
      if (stateFilter === "disabled" && mask.state !== "disabled") return false;
      if (stateFilter === "deleted" && mask.state !== "deleted") return false;
      const resolved = resolveMaskDomain(mask);
      return matchesSearchQuery(mask, searchQuery, mask.accountLabel, resolved?.domain);
    });
  }, [visibleMasks, stateFilter, searchQuery]);

  const currentSiteMasks = useMemo(() => {
    if (!currentSite || searchQuery.trim() || showCreateForm) return [];
    return filteredMasks.filter((mask) => {
      const resolved = resolveMaskDomain(mask);
      return resolved ? matchesDomain(resolved.domain, currentSite.domain) : false;
    });
  }, [currentSite, searchQuery, showCreateForm, filteredMasks]);

  const currentSiteIdSet = useMemo(
    () => new Set(currentSiteMasks.map((m) => `${m.accountId}:${m.id}`)),
    [currentSiteMasks],
  );

  const remainingMasks = useMemo(
    () => filteredMasks.filter((m) => !currentSiteIdSet.has(`${m.accountId}:${m.id}`)),
    [filteredMasks, currentSiteIdSet],
  );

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
        <div className="empty-state">Loading…</div>
      </div>
    );
  }

  return (
    <div className="app">
      <div className="sr-only" aria-live="polite" aria-atomic="true">
        {copiedEmail ? `Copied ${copiedEmail}` : ""}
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
          <span>Masked Email</span>
        </h1>

        <div className="header-controls">
          {accounts.length > 0 && view === "masks" && (
            <>
              <select
                className="account-select"
                aria-label="Filter by Fastmail account"
                value={selectedAccountId ?? accounts[0]!.id}
                onChange={(e) => void handleSelectAccount(e.target.value)}
              >
                {accounts.length > 1 && (
                  <option value={ALL_ACCOUNTS_FILTER}>All accounts ({accounts.length})</option>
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
                title="Refresh masked emails"
                aria-label={loading ? "Refreshing masked emails" : "Refresh masked emails"}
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
                ? "Switch to floating popup"
                : "Dock to side panel"
            }
            aria-label={
              settings.displayMode === "sidepanel"
                ? "Switch to floating popup"
                : "Dock to side panel"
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
              title="Settings & accounts"
              aria-label="Settings"
              aria-pressed={view === "settings"}
              onClick={() => setView((v) => (v === "settings" ? "masks" : "settings"))}
            >
              <SettingsIcon />
            </button>
          )}
        </div>
      </header>

      <main className="content">
        {statusNotice && (
          <div className="banner info" role="status">
            <span>{statusNotice}</span>
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setStatusNotice(null)}
              aria-label="Dismiss"
            >
              <CloseIcon size={14} />
            </button>
          </div>
        )}

        {view === "settings" ? (
          <AccountsView
            accounts={accounts}
            settings={settings}
            onUpdateSettings={handleUpdateSettings}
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
              <div className="banner success" role="status">
                <div className="banner-body">
                  <span>Created &amp; copied ({recentlyCreated.accountLabel}):</span>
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
                    <span>{copiedEmail === recentlyCreated.email ? "Copied" : "Copy"}</span>
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setRecentlyCreated(null)}
                    aria-label="Dismiss"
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
                    Retry
                  </button>
                  <button
                    type="button"
                    className="btn-ghost"
                    onClick={() => setView("settings")}
                  >
                    Settings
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
                    aria-label="Search masked emails"
                    placeholder="Search Masked Email… ( / )"
                    value={searchQuery}
                    onChange={(e) => setSearchQuery(e.target.value)}
                  />
                  <button
                    type="button"
                    className={showUnmatchedCurrentSitePrompt ? "btn-secondary" : "btn-primary"}
                    onClick={() => setShowCreateForm(true)}
                  >
                    + New
                  </button>
                </div>

                <div className="filter-pills" role="group" aria-label="Filter by state">
                  {(
                    [
                      ["active", `Active (${stateCounts.active})`],
                      ["disabled", `Disabled (${stateCounts.disabled})`],
                      ["deleted", `Deleted (${stateCounts.deleted})`],
                      ["all", `All (${stateCounts.all})`],
                    ] as const
                  ).map(([value, label]) => (
                    <button
                      key={value}
                      type="button"
                      aria-pressed={stateFilter === value}
                      className={`pill${stateFilter === value ? " active" : ""}`}
                      onClick={() => setStateFilter(value)}
                    >
                      {label}
                    </button>
                  ))}
                </div>
              </div>
            )}

            {currentSite && !searchQuery.trim() && !showCreateForm && (
              currentSiteMasks.length > 0 ? (
                <section className="site-section" aria-label="Current site masked emails">
                  <h2
                    className="section-title site-section-title"
                    title={`Current site · ${currentSite.domain}`}
                  >
                    Current site · {currentSite.domain}
                  </h2>
                  <div className="mask-list">
                    {currentSiteMasks.map((mask) => (
                      <MaskItem
                        key={`${mask.accountId}:${mask.id}`}
                        mask={mask}
                        highlighted
                        showAccountBadge={showAccountBadge}
                        remoteFaviconFallback={settings.remoteFaviconFallback}
                        copiedEmail={copiedEmail}
                        onCopy={copyToClipboard}
                        onUpdate={handleUpdateMask}
                        onDestroy={handleDestroyMask}
                      />
                    ))}
                  </div>
                </section>
              ) : showUnmatchedCurrentSitePrompt ? (
                <section className="card-highlight" aria-label="Current site masked emails">
                  <div className="section-header">
                    <div className="current-site-title">
                      <SiteIcon
                        domain={currentSite.domain}
                        fallbackLabel={currentSite.domain}
                        remoteFallbackEnabled={settings.remoteFaviconFallback}
                      />
                      <h2 className="section-title" title={`Current site · ${currentSite.domain}`}>
                        Current site · {currentSite.domain}
                      </h2>
                    </div>
                  </div>
                  <div className="current-site-empty">
                    <div className="current-site-empty-text">
                      No masked email for <strong>{currentSite.domain}</strong> yet.
                    </div>
                    <button
                      type="button"
                      className="btn-primary site-create-btn"
                      title={`Create for ${currentSite.domain}`}
                      onClick={() => setShowCreateForm(true)}
                    >
                      <span className="site-create-btn-label">
                        Create for {currentSite.domain}
                      </span>
                    </button>
                  </div>
                </section>
              ) : null
            )}

            {visibleMasks.length === 0 && loading && !hasLoadedOnce ? (
              <div className="mask-list" role="status" aria-label="Loading masked emails">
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
                {currentSiteMasks.length > 0 && (
                  <h2 className="section-title">Other masked emails ({remainingMasks.length})</h2>
                )}
                <div className="mask-list">
                  {remainingMasks.map((mask) => (
                    <MaskItem
                      key={`${mask.accountId}:${mask.id}`}
                      mask={mask}
                      showAccountBadge={showAccountBadge}
                      remoteFaviconFallback={settings.remoteFaviconFallback}
                      copiedEmail={copiedEmail}
                      onCopy={copyToClipboard}
                      onUpdate={handleUpdateMask}
                      onDestroy={handleDestroyMask}
                    />
                  ))}
                </div>
              </>
            ) : currentSiteMasks.length === 0 ? (
              <div className="empty-state">
                {searchQuery.trim()
                  ? `No masked emails match "${searchQuery.trim()}".`
                  : `No ${stateFilter === "all" ? "" : `${stateFilter} `}masked emails found.`}
              </div>
            ) : null}
          </>
        )}
      </main>
    </div>
  );
}
