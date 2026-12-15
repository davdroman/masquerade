import type {
  DisplayMode,
  ExtensionSettings,
  FastmailAccount,
  MaskedEmail,
  MaskedEmailState,
  StorageData,
  ThemeMode,
} from "./types";

const ACCOUNTS_KEY = "fastmail_accounts";
const SELECTED_ACCOUNT_KEY = "selected_account_id";
const SETTINGS_KEY = "extension_settings";
export const MASKED_EMAILS_CACHE_KEY = "maskedEmailsCache";

const VALID_MASKED_EMAIL_STATES = new Set<MaskedEmailState>([
  "enabled",
  "disabled",
  "pending",
  "deleted",
]);

export const ALL_ACCOUNTS_FILTER = "__all__";

export const DEFAULT_SETTINGS: ExtensionSettings = {
  displayMode: "sidepanel",
  remoteFaviconFallback: false,
  theme: "system",
  inlineEmailHelper: false,
  inlineShowExisting: true,
};

export function parseSettings(raw: unknown): ExtensionSettings {
  if (!raw || typeof raw !== "object") {
    return { ...DEFAULT_SETTINGS };
  }
  const obj = raw as Partial<ExtensionSettings>;
  const displayMode: DisplayMode = obj.displayMode === "popup" ? "popup" : "sidepanel";
  const remoteFaviconFallback = obj.remoteFaviconFallback === true;
  const theme: ThemeMode =
    obj.theme === "light" || obj.theme === "dark" || obj.theme === "system"
      ? obj.theme
      : "system";
  const inlineEmailHelper = obj.inlineEmailHelper === true;
  const inlineShowExisting = obj.inlineShowExisting !== false;
  return {
    displayMode,
    remoteFaviconFallback,
    theme,
    inlineEmailHelper,
    inlineShowExisting,
  };
}

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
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
 * Tokens never leave this device (never written to chrome.storage.sync).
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
}

export async function saveSelectedAccountId(accountId: string | null): Promise<void> {
  if (accountId === null) {
    await chrome.storage.local.remove(SELECTED_ACCOUNT_KEY);
  } else {
    await chrome.storage.local.set({ [SELECTED_ACCOUNT_KEY]: accountId });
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
  await chrome.storage.local.set({ [SETTINGS_KEY]: next });
  return next;
}

export async function addAccount(
  account: Omit<FastmailAccount, "id" | "addedAt">,
): Promise<StorageData> {
  const data = await loadStorage();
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
