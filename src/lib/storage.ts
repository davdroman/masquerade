import {
  ALL_ACCOUNTS_FILTER,
  type BackupPayload,
  type BackupSettings,
  extractBackupSettings,
  mergeAccounts,
  parseBackupSettings,
  sanitizeAccount,
} from "./backup";
import type {
  ExtensionSettings,
  FastmailAccount,
  MaskedEmail,
  MaskedEmailState,
  StorageData,
} from "./types";

export { ALL_ACCOUNTS_FILTER };

const ACCOUNTS_KEY = "fastmail_accounts";
const SELECTED_ACCOUNT_KEY = "selected_account_id";
const SETTINGS_KEY = "extension_settings";
export const MASKED_EMAILS_CACHE_KEY = "maskedEmailsCache";
export const INLINE_HELPER_PROMPT_KEY = "inline_helper_prompt_state";

export type InlineHelperPromptState = "onboarding" | "permission" | "dismissed";

export const SYNC_ACCOUNTS_KEY = "fastmail_accounts";
export const SYNC_SELECTED_ACCOUNT_KEY = "selected_account_id";
export const SYNC_SETTINGS_KEY = "extension_settings";

const VALID_MASKED_EMAIL_STATES = new Set<MaskedEmailState>([
  "enabled",
  "disabled",
  "pending",
  "deleted",
]);

export const DEFAULT_SETTINGS: ExtensionSettings = {
  displayMode: "sidepanel",
  remoteFaviconFallback: false,
  theme: "system",
  inlineEmailHelper: false,
  inlineShowExisting: true,
  autoPrefixAddresses: false,
  chromeSyncEnabled: false,
};

export function parseSettings(raw: unknown): ExtensionSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Partial<ExtensionSettings>;
  const base = parseBackupSettings(obj);
  return {
    ...base,
    chromeSyncEnabled: obj.chromeSyncEnabled === true,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

function getChromeSyncArea(): chrome.storage.SyncStorageArea | null {
  return typeof chrome !== "undefined" && chrome.storage?.sync ? chrome.storage.sync : null;
}

function resolveSelectedAccountId(
  selectedRaw: string | null,
  accounts: FastmailAccount[],
): string | null {
  if (accounts.length === 0) {
    return null;
  }
  if (selectedRaw === ALL_ACCOUNTS_FILTER || accounts.some((acc) => acc.id === selectedRaw)) {
    return selectedRaw;
  }
  return accounts[0]?.id ?? null;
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

function areSettingsEqual(a: ExtensionSettings, b: ExtensionSettings): boolean {
  return (
    a.displayMode === b.displayMode &&
    a.remoteFaviconFallback === b.remoteFaviconFallback &&
    a.theme === b.theme &&
    a.inlineEmailHelper === b.inlineEmailHelper &&
    a.inlineShowExisting === b.inlineShowExisting &&
    a.autoPrefixAddresses === b.autoPrefixAddresses &&
    a.chromeSyncEnabled === b.chromeSyncEnabled
  );
}

async function isChromeSyncEnabledLocally(): Promise<boolean> {
  const result = await chrome.storage.local.get(SETTINGS_KEY);
  return parseSettings(result[SETTINGS_KEY]).chromeSyncEnabled;
}

async function syncSetSafely(items: Record<string, unknown>): Promise<void> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return;
  try {
    await syncArea.set(items);
  } catch {
    // Never let Chrome Sync quota/network errors break local writes.
  }
}

async function syncRemoveSafely(keys: string | string[]): Promise<void> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return;
  try {
    await syncArea.remove(keys);
  } catch {
    // Never let Chrome Sync quota/network errors break local writes.
  }
}

interface ChromeSyncState {
  hasAccountsKey: boolean;
  accounts: FastmailAccount[];
  hasSettings: boolean;
  settings: BackupSettings;
  hasSelectedAccountKey: boolean;
  selectedAccountId: string | null;
}

function sanitizeSyncAccounts(raw: unknown): FastmailAccount[] {
  if (!Array.isArray(raw)) return [];
  const valid: FastmailAccount[] = [];
  for (const item of raw) {
    const account = sanitizeAccount(item);
    if (account) {
      valid.push(account);
    }
  }
  return valid;
}

async function loadChromeSyncState(
  syncArea: chrome.storage.SyncStorageArea,
): Promise<ChromeSyncState> {
  const raw = await syncArea.get([
    SYNC_ACCOUNTS_KEY,
    SYNC_SELECTED_ACCOUNT_KEY,
    SYNC_SETTINGS_KEY,
  ]);

  const hasAccountsKey = Array.isArray(raw[SYNC_ACCOUNTS_KEY]);
  const accounts = sanitizeSyncAccounts(raw[SYNC_ACCOUNTS_KEY]);
  const hasSettings = isPlainRecord(raw[SYNC_SETTINGS_KEY]);
  const settings = parseBackupSettings(raw[SYNC_SETTINGS_KEY]);
  const hasSelectedAccountKey = typeof raw[SYNC_SELECTED_ACCOUNT_KEY] === "string";
  const selectedAccountId = hasSelectedAccountKey
    ? (raw[SYNC_SELECTED_ACCOUNT_KEY] as string)
    : null;

  return {
    hasAccountsKey,
    accounts,
    hasSettings,
    settings,
    hasSelectedAccountKey,
    selectedAccountId,
  };
}

function parseMaskedEmail(raw: unknown): MaskedEmail | null {
  if (!isPlainRecord(raw)) return null;
  if (typeof raw.id !== "string" || raw.id.length === 0) return null;
  if (typeof raw.email !== "string" || raw.email.length === 0) return null;
  if (
    typeof raw.state !== "string" ||
    !VALID_MASKED_EMAIL_STATES.has(raw.state as MaskedEmailState)
  ) {
    return null;
  }

  return {
    id: raw.id,
    email: raw.email,
    state: raw.state as MaskedEmailState,
    forDomain: typeof raw.forDomain === "string" ? raw.forDomain : "",
    description: typeof raw.description === "string" ? raw.description : "",
    url: typeof raw.url === "string" ? raw.url : null,
    createdBy: typeof raw.createdBy === "string" ? raw.createdBy : "",
    createdAt: typeof raw.createdAt === "string" ? raw.createdAt : "",
    lastMessageAt: typeof raw.lastMessageAt === "string" ? raw.lastMessageAt : null,
  };
}

export function parseMaskedEmailsCache(raw: unknown): Record<string, MaskedEmail[]> {
  if (!isPlainRecord(raw)) {
    return {};
  }

  const parsed: Record<string, MaskedEmail[]> = {};
  for (const [accountId, list] of Object.entries(raw)) {
    if (
      !accountId ||
      accountId === "__proto__" ||
      accountId === "constructor" ||
      accountId === "prototype"
    ) {
      continue;
    }
    if (!Array.isArray(list)) {
      continue;
    }
    const validItems: MaskedEmail[] = [];
    for (const item of list) {
      const mask = parseMaskedEmail(item);
      if (mask) {
        validItems.push(mask);
      }
    }
    parsed[accountId] = validItems;
  }

  return parsed;
}

export async function loadMaskedEmailsCache(): Promise<Record<string, MaskedEmail[]>> {
  const result = await chrome.storage.local.get(MASKED_EMAILS_CACHE_KEY);
  return parseMaskedEmailsCache(result[MASKED_EMAILS_CACHE_KEY]);
}

export async function saveMaskedEmailsCache(
  cache: Record<string, MaskedEmail[]>,
): Promise<void> {
  await chrome.storage.local.set({ [MASKED_EMAILS_CACHE_KEY]: cache });
}

export async function upsertCachedMaskedEmail(
  accountId: string,
  mask: MaskedEmail,
): Promise<void> {
  if (
    !accountId ||
    accountId === "__proto__" ||
    accountId === "constructor" ||
    accountId === "prototype"
  ) {
    return;
  }
  const cache = await loadMaskedEmailsCache();
  const existing = cache[accountId] ?? [];
  const nextList = [mask, ...existing.filter((item) => item.id !== mask.id)];
  await saveMaskedEmailsCache({
    ...cache,
    [accountId]: nextList,
  });
}

/**
 * Reads all saved Fastmail accounts, selected account, and settings from chrome.storage.local.
 * Local storage is always the source of truth; data is only mirrored to chrome.storage.sync
 * when the user explicitly opts in via `chromeSyncEnabled`.
 */
export async function loadStorage(): Promise<StorageData> {
  const result = await chrome.storage.local.get([
    ACCOUNTS_KEY,
    SELECTED_ACCOUNT_KEY,
    SETTINGS_KEY,
  ]);
  const accounts = Array.isArray(result[ACCOUNTS_KEY])
    ? (result[ACCOUNTS_KEY] as FastmailAccount[])
    : [];
  const selectedRaw =
    typeof result[SELECTED_ACCOUNT_KEY] === "string" ? result[SELECTED_ACCOUNT_KEY] : null;

  const validSelected =
    selectedRaw === ALL_ACCOUNTS_FILTER || accounts.some((acc) => acc.id === selectedRaw)
      ? selectedRaw
      : (accounts[0]?.id ?? null);

  return {
    accounts,
    selectedAccountId: validSelected,
    settings: parseSettings(result[SETTINGS_KEY]),
  };
}

export async function saveAccounts(accounts: FastmailAccount[]): Promise<void> {
  await chrome.storage.local.set({ [ACCOUNTS_KEY]: accounts });
  if (await isChromeSyncEnabledLocally()) {
    await syncSetSafely({ [SYNC_ACCOUNTS_KEY]: accounts });
  }
}

export async function saveSelectedAccountId(accountId: string | null): Promise<void> {
  if (accountId === null) {
    await chrome.storage.local.remove(SELECTED_ACCOUNT_KEY);
  } else {
    await chrome.storage.local.set({ [SELECTED_ACCOUNT_KEY]: accountId });
  }
  if (await isChromeSyncEnabledLocally()) {
    if (accountId === null) {
      await syncRemoveSafely(SYNC_SELECTED_ACCOUNT_KEY);
    } else {
      await syncSetSafely({ [SYNC_SELECTED_ACCOUNT_KEY]: accountId });
    }
  }
}

export function parseInlineHelperPromptState(raw: unknown): InlineHelperPromptState | null {
  return raw === "onboarding" || raw === "permission" || raw === "dismissed" ? raw : null;
}

export async function loadInlineHelperPromptState(): Promise<InlineHelperPromptState | null> {
  const result = await chrome.storage.local.get(INLINE_HELPER_PROMPT_KEY);
  return parseInlineHelperPromptState(result[INLINE_HELPER_PROMPT_KEY]);
}

export async function saveInlineHelperPromptState(
  state: InlineHelperPromptState | null,
): Promise<void> {
  if (state === null) {
    await chrome.storage.local.remove(INLINE_HELPER_PROMPT_KEY);
  } else {
    await chrome.storage.local.set({ [INLINE_HELPER_PROMPT_KEY]: state });
  }
}

export async function updateSettings(
  patch: Partial<ExtensionSettings>,
): Promise<ExtensionSettings> {
  const data = await loadStorage();
  const next: ExtensionSettings = {
    ...data.settings,
    ...patch,
  };
  const localWrites: Record<string, unknown> = { [SETTINGS_KEY]: next };
  if (patch.inlineEmailHelper !== undefined || next.inlineEmailHelper) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "dismissed";
  }
  await chrome.storage.local.set(localWrites);
  if (next.chromeSyncEnabled) {
    await syncSetSafely({ [SYNC_SETTINGS_KEY]: extractBackupSettings(next) });
  }
  return next;
}

export async function addAccount(
  account: Omit<FastmailAccount, "id" | "addedAt">,
): Promise<StorageData> {
  const data = await loadStorage();
  const wasEmpty = data.accounts.length === 0;
  const existingIndex = data.accounts.findIndex(
    (a) => a.jmapAccountId === account.jmapAccountId && a.username === account.username,
  );

  const newAccount: FastmailAccount = {
    ...account,
    id: existingIndex >= 0 ? data.accounts[existingIndex]!.id : crypto.randomUUID(),
    addedAt: existingIndex >= 0 ? data.accounts[existingIndex]!.addedAt : new Date().toISOString(),
  };

  const nextAccounts =
    existingIndex >= 0
      ? data.accounts.map((a, idx) => (idx === existingIndex ? newAccount : a))
      : [...data.accounts, newAccount];

  await saveAccounts(nextAccounts);
  await saveSelectedAccountId(newAccount.id);

  if (wasEmpty && !data.settings.inlineEmailHelper) {
    const currentPrompt = await loadInlineHelperPromptState();
    if (currentPrompt !== "dismissed" && currentPrompt !== "permission") {
      await saveInlineHelperPromptState("onboarding");
    }
  }

  return {
    ...data,
    accounts: nextAccounts,
    selectedAccountId: newAccount.id,
  };
}

export async function renameAccount(accountId: string, newLabel: string): Promise<StorageData> {
  const data = await loadStorage();
  const trimmed = newLabel.trim();
  if (!trimmed) return data;

  const nextAccounts = data.accounts.map((a) =>
    a.id === accountId ? { ...a, label: trimmed } : a,
  );
  await saveAccounts(nextAccounts);
  return {
    ...data,
    accounts: nextAccounts,
  };
}

export function reorderAccountList<T>(items: readonly T[], fromIndex: number, toIndex: number): T[] {
  if (
    fromIndex === toIndex ||
    fromIndex < 0 ||
    toIndex < 0 ||
    fromIndex >= items.length ||
    toIndex >= items.length
  ) {
    return [...items];
  }
  const next = [...items];
  const [moved] = next.splice(fromIndex, 1);
  if (moved === undefined) return [...items];
  next.splice(toIndex, 0, moved);
  return next;
}

export async function reorderAccounts(fromIndex: number, toIndex: number): Promise<StorageData> {
  const data = await loadStorage();
  const nextAccounts = reorderAccountList(data.accounts, fromIndex, toIndex);
  await saveAccounts(nextAccounts);
  return {
    ...data,
    accounts: nextAccounts,
  };
}

export async function updateAccountMaskDomains(
  domainByAccountId: Record<string, string>,
): Promise<FastmailAccount[] | null> {
  const data = await loadStorage();
  let changed = false;
  const nextAccounts = data.accounts.map((a) => {
    const nextDomain = domainByAccountId[a.id];
    if (nextDomain && nextDomain !== a.defaultMaskDomain) {
      changed = true;
      return { ...a, defaultMaskDomain: nextDomain };
    }
    return a;
  });
  if (!changed) {
    return null;
  }
  await saveAccounts(nextAccounts);
  return nextAccounts;
}

export async function removeAccount(accountId: string): Promise<StorageData> {
  const data = await loadStorage();
  const nextAccounts = data.accounts.filter((a) => a.id !== accountId);
  const nextSelected =
    data.selectedAccountId === accountId
      ? (nextAccounts[0]?.id ?? null)
      : nextAccounts.length === 0
        ? null
        : data.selectedAccountId;

  await saveAccounts(nextAccounts);
  await saveSelectedAccountId(nextSelected);

  const cache = await loadMaskedEmailsCache();
  if (Object.prototype.hasOwnProperty.call(cache, accountId)) {
    delete cache[accountId];
    await saveMaskedEmailsCache(cache);
  }

  return {
    ...data,
    accounts: nextAccounts,
    selectedAccountId: nextSelected,
  };
}

/**
 * Checks whether `chrome.storage.sync` currently contains saved accounts or settings.
 */
export async function hasChromeSyncData(): Promise<boolean> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return false;
  try {
    const state = await loadChromeSyncState(syncArea);
    return state.accounts.length > 0 || state.hasSettings;
  } catch {
    return false;
  }
}

/**
 * Pushes local accounts, selectedAccountId, and syncable settings (omitting `chromeSyncEnabled`)
 * to `chrome.storage.sync`.
 */
export async function pushLocalToChromeSync(data?: StorageData): Promise<void> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return;
  const resolved = data ?? (await loadStorage());
  const syncSettings = extractBackupSettings(resolved.settings);

  if (resolved.selectedAccountId === null) {
    await syncArea.set({
      [SYNC_ACCOUNTS_KEY]: resolved.accounts,
      [SYNC_SETTINGS_KEY]: syncSettings,
    });
    await syncArea.remove(SYNC_SELECTED_ACCOUNT_KEY);
  } else {
    await syncArea.set({
      [SYNC_ACCOUNTS_KEY]: resolved.accounts,
      [SYNC_SETTINGS_KEY]: syncSettings,
      [SYNC_SELECTED_ACCOUNT_KEY]: resolved.selectedAccountId,
    });
  }
}

/**
 * Enables opt-in Chrome Sync, reconciling local and remote state cleanly:
 * - Local empty + remote populated: pulls remote accounts, settings, and selectedAccountId.
 * - Local populated + remote empty: pushes local accounts and settings to sync.
 * - Both populated: merges accounts, keeps local settings, saves locally, and pushes merged state.
 */
export async function enableChromeSync(options?: {
  canEnableInline?: boolean;
}): Promise<{
  data: StorageData;
  pulledCount: number;
  pushedCount: number;
  needsInlinePermission: boolean;
}> {
  const local = await loadStorage();
  const syncArea = getChromeSyncArea();
  if (!syncArea) {
    const nextSettings: ExtensionSettings = { ...local.settings, chromeSyncEnabled: true };
    await chrome.storage.local.set({ [SETTINGS_KEY]: nextSettings });
    return {
      data: { ...local, settings: nextSettings },
      pulledCount: 0,
      pushedCount: 0,
      needsInlinePermission: false,
    };
  }

  const remote = await loadChromeSyncState(syncArea);

  let nextAccounts: FastmailAccount[];
  let nextSettings: ExtensionSettings;
  let nextSelectedAccountId: string | null;
  let pulledCount = 0;
  let shouldPush = false;
  let needsInlinePermission = false;

  const canEnableInline = options?.canEnableInline !== false;

  if (local.accounts.length === 0 && remote.accounts.length > 0) {
    nextAccounts = remote.accounts;
    pulledCount = remote.accounts.length;
    const baseSettings = remote.hasSettings
      ? remote.settings
      : extractBackupSettings(local.settings);
    if (baseSettings.inlineEmailHelper && !canEnableInline) {
      needsInlinePermission = true;
    }
    nextSettings = {
      ...baseSettings,
      inlineEmailHelper: baseSettings.inlineEmailHelper && canEnableInline,
      chromeSyncEnabled: true,
    };
    nextSelectedAccountId = resolveSelectedAccountId(remote.selectedAccountId, nextAccounts);
    shouldPush = !remote.hasSettings;
  } else if (local.accounts.length > 0 && remote.accounts.length === 0) {
    nextAccounts = local.accounts;
    nextSettings = { ...local.settings, chromeSyncEnabled: true };
    nextSelectedAccountId = resolveSelectedAccountId(local.selectedAccountId, nextAccounts);
    shouldPush = true;
  } else if (local.accounts.length > 0 && remote.accounts.length > 0) {
    const merged = mergeAccounts(local.accounts, remote.accounts);
    nextAccounts = merged.accounts;
    pulledCount = merged.added;
    nextSettings = { ...local.settings, chromeSyncEnabled: true };
    nextSelectedAccountId = resolveSelectedAccountId(local.selectedAccountId, nextAccounts);
    shouldPush = true;
  } else {
    nextAccounts = [];
    const baseSettings = remote.hasSettings
      ? remote.settings
      : extractBackupSettings(local.settings);
    if (baseSettings.inlineEmailHelper && !canEnableInline) {
      needsInlinePermission = true;
    }
    nextSettings = {
      ...baseSettings,
      inlineEmailHelper: baseSettings.inlineEmailHelper && canEnableInline,
      chromeSyncEnabled: true,
    };
    nextSelectedAccountId = null;
    shouldPush = !remote.hasSettings;
  }

  const currentPrompt = await loadInlineHelperPromptState();
  const localWrites: Record<string, unknown> = {
    [ACCOUNTS_KEY]: nextAccounts,
    [SETTINGS_KEY]: nextSettings,
  };
  if (needsInlinePermission) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "permission";
  } else if (nextSettings.inlineEmailHelper) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "dismissed";
  } else if (
    (pulledCount > 0 || (local.accounts.length === 0 && remote.hasSettings)) &&
    currentPrompt !== "dismissed"
  ) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "onboarding";
  }
  if (nextSelectedAccountId !== null) {
    localWrites[SELECTED_ACCOUNT_KEY] = nextSelectedAccountId;
  }
  await chrome.storage.local.set(localWrites);
  if (nextSelectedAccountId === null) {
    await chrome.storage.local.remove(SELECTED_ACCOUNT_KEY);
  }

  const nextData: StorageData = {
    accounts: nextAccounts,
    selectedAccountId: nextSelectedAccountId,
    settings: nextSettings,
  };

  if (shouldPush) {
    await pushLocalToChromeSync(nextData);
  }

  return {
    data: nextData,
    pulledCount,
    pushedCount: nextAccounts.length,
    needsInlinePermission,
  };
}

/**
 * Disables Chrome Sync locally without deleting local accounts or remote sync data.
 */
export async function disableChromeSync(): Promise<ExtensionSettings> {
  return updateSettings({ chromeSyncEnabled: false });
}

/**
 * Removes all Masquerade keys from `chrome.storage.sync` without touching local storage.
 */
export async function clearChromeSyncData(): Promise<void> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return;
  await syncArea.remove([SYNC_ACCOUNTS_KEY, SYNC_SETTINGS_KEY, SYNC_SELECTED_ACCOUNT_KEY]);
}

/**
 * Pulls changes from `chrome.storage.sync` into `chrome.storage.local` when `chromeSyncEnabled`
 * is `true` and remote data differs from local data. Returns updated `StorageData` when local
 * storage was updated, or `null` if sync is disabled, empty, or already in sync.
 */
export async function pullChromeSyncIntoLocal(): Promise<StorageData | null> {
  const syncArea = getChromeSyncArea();
  if (!syncArea) return null;

  const local = await loadStorage();
  if (!local.settings.chromeSyncEnabled) {
    return null;
  }

  const remote = await loadChromeSyncState(syncArea);
  if (!remote.hasAccountsKey && !remote.hasSettings && !remote.hasSelectedAccountKey) {
    return null;
  }

  const nextAccounts = remote.hasAccountsKey ? remote.accounts : local.accounts;
  const nextSettings: ExtensionSettings = remote.hasSettings
    ? { ...remote.settings, chromeSyncEnabled: true }
    : local.settings;

  const preferredSelected = remote.hasSelectedAccountKey
    ? remote.selectedAccountId
    : local.selectedAccountId;
  const nextSelectedAccountId = resolveSelectedAccountId(preferredSelected, nextAccounts);

  const accountsChanged = !areAccountsEqual(local.accounts, nextAccounts);
  const settingsChanged = !areSettingsEqual(local.settings, nextSettings);
  const selectedChanged = local.selectedAccountId !== nextSelectedAccountId;

  if (!accountsChanged && !settingsChanged && !selectedChanged) {
    return null;
  }

  const localWrites: Record<string, unknown> = {};
  if (accountsChanged) {
    localWrites[ACCOUNTS_KEY] = nextAccounts;
  }
  if (settingsChanged) {
    localWrites[SETTINGS_KEY] = nextSettings;
  }
  if (selectedChanged && nextSelectedAccountId !== null) {
    localWrites[SELECTED_ACCOUNT_KEY] = nextSelectedAccountId;
  }

  if (Object.keys(localWrites).length > 0) {
    await chrome.storage.local.set(localWrites);
  }
  if (selectedChanged && nextSelectedAccountId === null) {
    await chrome.storage.local.remove(SELECTED_ACCOUNT_KEY);
  }

  return {
    accounts: nextAccounts,
    selectedAccountId: nextSelectedAccountId,
    settings: nextSettings,
  };
}

/**
 * Merges a validated backup payload into local storage, preserving `chromeSyncEnabled`,
 * respecting host permission for `inlineEmailHelper`, and mirroring to sync when enabled.
 */
export async function applyBackupToStorage(
  backup: BackupPayload,
  options: { canEnableInline?: boolean } = {},
): Promise<{
  data: StorageData;
  added: number;
  updated: number;
  needsInlinePermission: boolean;
}> {
  const local = await loadStorage();
  const merged = mergeAccounts(local.accounts, backup.accounts);
  const canEnableInline = options.canEnableInline === true;
  const wantsInline = backup.settings.inlineEmailHelper === true;
  const needsInlinePermission = wantsInline && !canEnableInline;

  const nextSettings: ExtensionSettings = {
    ...extractBackupSettings(backup.settings),
    inlineEmailHelper: wantsInline && canEnableInline,
    chromeSyncEnabled: local.settings.chromeSyncEnabled,
  };

  const preferredSelected =
    local.accounts.length === 0 ? backup.selectedAccountId : local.selectedAccountId;
  const nextSelectedAccountId = resolveSelectedAccountId(preferredSelected, merged.accounts);

  const currentPrompt = await loadInlineHelperPromptState();
  const localWrites: Record<string, unknown> = {
    [ACCOUNTS_KEY]: merged.accounts,
    [SETTINGS_KEY]: nextSettings,
  };
  if (needsInlinePermission) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "permission";
  } else if (nextSettings.inlineEmailHelper) {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "dismissed";
  } else if (currentPrompt !== "dismissed") {
    localWrites[INLINE_HELPER_PROMPT_KEY] = "onboarding";
  }
  if (nextSelectedAccountId !== null) {
    localWrites[SELECTED_ACCOUNT_KEY] = nextSelectedAccountId;
  }
  await chrome.storage.local.set(localWrites);
  if (nextSelectedAccountId === null) {
    await chrome.storage.local.remove(SELECTED_ACCOUNT_KEY);
  }

  const nextData: StorageData = {
    accounts: merged.accounts,
    selectedAccountId: nextSelectedAccountId,
    settings: nextSettings,
  };

  if (nextSettings.chromeSyncEnabled) {
    try {
      await pushLocalToChromeSync(nextData);
    } catch {
      // Never let Chrome Sync quota/network errors fail backup import.
    }
  }

  return {
    data: nextData,
    added: merged.added,
    updated: merged.updated,
    needsInlinePermission,
  };
}

export function onAccountsChanged(
  callback: (accounts: FastmailAccount[], prevAccounts?: FastmailAccount[]) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName === "local" && changes[ACCOUNTS_KEY]) {
      const next = Array.isArray(changes[ACCOUNTS_KEY].newValue)
        ? (changes[ACCOUNTS_KEY].newValue as FastmailAccount[])
        : [];
      const prev = Array.isArray(changes[ACCOUNTS_KEY].oldValue)
        ? (changes[ACCOUNTS_KEY].oldValue as FastmailAccount[])
        : undefined;
      callback(next, prev);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function onSettingsChanged(
  callback: (settings: ExtensionSettings, prevSettings?: ExtensionSettings) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName === "local" && changes[SETTINGS_KEY]) {
      const next = parseSettings(changes[SETTINGS_KEY].newValue);
      const prev =
        changes[SETTINGS_KEY].oldValue !== undefined
          ? parseSettings(changes[SETTINGS_KEY].oldValue)
          : undefined;
      callback(next, prev);
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function onMaskedEmailsCacheChanged(
  callback: (cache: Record<string, MaskedEmail[]>) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName === "local" && changes[MASKED_EMAILS_CACHE_KEY]) {
      callback(parseMaskedEmailsCache(changes[MASKED_EMAILS_CACHE_KEY].newValue));
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function onInlineHelperPromptStateChanged(
  callback: (state: InlineHelperPromptState | null) => void,
): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (areaName === "local" && changes[INLINE_HELPER_PROMPT_KEY]) {
      callback(parseInlineHelperPromptState(changes[INLINE_HELPER_PROMPT_KEY].newValue));
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}

export function onChromeSyncChanged(callback: () => void): () => void {
  const listener = (
    changes: Record<string, chrome.storage.StorageChange>,
    areaName: string,
  ) => {
    if (
      areaName === "sync" &&
      (changes[SYNC_ACCOUNTS_KEY] ||
        changes[SYNC_SETTINGS_KEY] ||
        changes[SYNC_SELECTED_ACCOUNT_KEY])
    ) {
      callback();
    }
  };
  chrome.storage.onChanged.addListener(listener);
  return () => chrome.storage.onChanged.removeListener(listener);
}
