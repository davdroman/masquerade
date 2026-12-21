import type {
  DisplayMode,
  ExtensionSettings,
  FastmailAccount,
  StorageData,
  ThemeMode,
} from "./types";

export const ALL_ACCOUNTS_FILTER = "__all__";
export const BACKUP_FORMAT = "masquerade-backup" as const;
export const BACKUP_VERSION = 1 as const;
export const BACKUP_KDF = "PBKDF2-SHA256" as const;

export const DEFAULT_PBKDF2_ITERATIONS = 600_000;
export const MIN_PBKDF2_ITERATIONS = 10_000;
export const MAX_PBKDF2_ITERATIONS = 2_000_000;

const SALT_BYTE_LENGTH = 16;
const IV_BYTE_LENGTH = 12;

export interface BackupSettings {
  displayMode: DisplayMode;
  remoteFaviconFallback: boolean;
  theme: ThemeMode;
  inlineEmailHelper: boolean;
  inlineShowExisting: boolean;
  autoPrefixAddresses: boolean;
}

export interface BackupPayload {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  encrypted: false;
  exportedAt: string;
  accounts: FastmailAccount[];
  selectedAccountId: string | null;
  settings: BackupSettings;
}

export interface EncryptedBackupEnvelope {
  format: typeof BACKUP_FORMAT;
  version: typeof BACKUP_VERSION;
  encrypted: true;
  kdf: typeof BACKUP_KDF;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
}

export type BackupInspection =
  | { valid: true; encrypted: true }
  | { valid: true; encrypted: false; accountCount: number; inlineEmailHelper: boolean }
  | { valid: false; errorCode: "invalid_json" | "invalid_format" | "unsupported_version" };

export type BackupErrorCode =
  | "invalid_json"
  | "invalid_format"
  | "unsupported_version"
  | "passphrase_required"
  | "decrypt_failed"
  | "no_valid_accounts";

export interface ApplyBackupRequest {
  type: "FME_APPLY_BACKUP";
  rawJson: string;
}

export interface BackupApplyResult {
  data: StorageData;
  added: number;
  updated: number;
  needsInlinePermission: boolean;
}

export type ApplyBackupResponse =
  | {
      ok: true;
      result: BackupApplyResult;
    }
  | {
      ok: false;
      errorCode?: BackupErrorCode;
      error: string;
    };

export class BackupError extends Error {
  readonly code: BackupErrorCode;

  constructor(code: BackupErrorCode, message?: string) {
    super(message ?? code);
    this.name = "BackupError";
    this.code = code;
  }
}

export const DEFAULT_BACKUP_SETTINGS: BackupSettings = {
  displayMode: "sidepanel",
  remoteFaviconFallback: false,
  theme: "system",
  inlineEmailHelper: false,
  inlineShowExisting: true,
  autoPrefixAddresses: false,
};

function isPlainRecord(value: unknown): value is Record<string, unknown> {
  return Boolean(value) && typeof value === "object" && !Array.isArray(value);
}

export function parseBackupSettings(raw: unknown): BackupSettings {
  if (!isPlainRecord(raw)) {
    return { ...DEFAULT_BACKUP_SETTINGS };
  }
  const displayMode: DisplayMode = raw.displayMode === "popup" ? "popup" : "sidepanel";
  const remoteFaviconFallback = raw.remoteFaviconFallback === true;
  const theme: ThemeMode =
    raw.theme === "light" || raw.theme === "dark" || raw.theme === "system" ? raw.theme : "system";
  const inlineEmailHelper = raw.inlineEmailHelper === true;
  const inlineShowExisting = raw.inlineShowExisting !== false;
  const autoPrefixAddresses = raw.autoPrefixAddresses === true;

  return {
    displayMode,
    remoteFaviconFallback,
    theme,
    inlineEmailHelper,
    inlineShowExisting,
    autoPrefixAddresses,
  };
}

export function extractBackupSettings(settings: ExtensionSettings | BackupSettings): BackupSettings {
  return {
    displayMode: settings.displayMode === "popup" ? "popup" : "sidepanel",
    remoteFaviconFallback: settings.remoteFaviconFallback === true,
    theme:
      settings.theme === "light" || settings.theme === "dark" || settings.theme === "system"
        ? settings.theme
        : "system",
    inlineEmailHelper: settings.inlineEmailHelper === true,
    inlineShowExisting: settings.inlineShowExisting !== false,
    autoPrefixAddresses: settings.autoPrefixAddresses === true,
  };
}

/**
 * Validates that an API URL points to an HTTPS Fastmail host (`fastmail.com` or `*.fastmail.com`).
 */
export function validateFastmailApiUrl(raw: unknown): string | null {
  if (typeof raw !== "string") return null;
  const trimmed = raw.trim();
  if (!trimmed) return null;

  let parsed: URL;
  try {
    parsed = new URL(trimmed);
  } catch {
    return null;
  }

  if (parsed.protocol !== "https:") {
    return null;
  }

  const host = parsed.hostname.toLowerCase();
  if (host !== "fastmail.com" && !host.endsWith(".fastmail.com")) {
    return null;
  }

  return parsed.toString();
}

function readNonEmptyString(value: unknown): string | null {
  if (typeof value !== "string") return null;
  const trimmed = value.trim();
  return trimmed.length > 0 ? trimmed : null;
}

export function sanitizeAccount(raw: unknown): FastmailAccount | null {
  if (!isPlainRecord(raw)) return null;

  const label = readNonEmptyString(raw.label);
  const username = readNonEmptyString(raw.username);
  const apiToken = readNonEmptyString(raw.apiToken);
  const jmapAccountId = readNonEmptyString(raw.jmapAccountId);
  const apiUrl = validateFastmailApiUrl(raw.apiUrl);

  if (!label || !username || !apiToken || !jmapAccountId || !apiUrl) {
    return null;
  }

  const id = readNonEmptyString(raw.id) ?? crypto.randomUUID();
  const addedAt = readNonEmptyString(raw.addedAt) ?? new Date().toISOString();
  const defaultMaskDomain = readNonEmptyString(raw.defaultMaskDomain);

  const account: FastmailAccount = {
    id,
    label,
    username,
    apiToken,
    jmapAccountId,
    apiUrl,
    addedAt,
  };

  if (defaultMaskDomain) {
    account.defaultMaskDomain = defaultMaskDomain;
  }

  return account;
}

function cloneAccount(account: FastmailAccount): FastmailAccount {
  const copy: FastmailAccount = {
    id: account.id,
    label: account.label,
    username: account.username,
    apiToken: account.apiToken,
    jmapAccountId: account.jmapAccountId,
    apiUrl: account.apiUrl,
    addedAt: account.addedAt,
  };
  if (account.defaultMaskDomain !== undefined && account.defaultMaskDomain.length > 0) {
    copy.defaultMaskDomain = account.defaultMaskDomain;
  }
  return copy;
}

function bytesToBase64(bytes: Uint8Array): string {
  let binary = "";
  const chunkSize = 0x8000;
  for (let i = 0; i < bytes.length; i += chunkSize) {
    const chunk = bytes.subarray(i, i + chunkSize);
    binary += String.fromCharCode(...chunk);
  }
  return btoa(binary);
}

function base64ToBytes(encoded: string): Uint8Array<ArrayBuffer> {
  const binary = atob(encoded);
  const buffer = new ArrayBuffer(binary.length);
  const bytes = new Uint8Array(buffer);
  for (let i = 0; i < binary.length; i += 1) {
    bytes[i] = binary.charCodeAt(i);
  }
  return bytes;
}

function isValidIterationCount(iterations: unknown): iterations is number {
  return (
    typeof iterations === "number" &&
    Number.isInteger(iterations) &&
    iterations >= MIN_PBKDF2_ITERATIONS &&
    iterations <= MAX_PBKDF2_ITERATIONS
  );
}

async function deriveAesKey(
  passphrase: string,
  salt: Uint8Array<ArrayBuffer>,
  iterations: number,
  usage: "encrypt" | "decrypt",
): Promise<CryptoKey> {
  const encoder = new TextEncoder();
  const keyMaterial = await crypto.subtle.importKey(
    "raw",
    encoder.encode(passphrase),
    "PBKDF2",
    false,
    ["deriveKey"],
  );
  return crypto.subtle.deriveKey(
    {
      name: "PBKDF2",
      salt,
      iterations,
      hash: "SHA-256",
    },
    keyMaterial,
    { name: "AES-GCM", length: 256 },
    false,
    [usage],
  );
}

function isValidEncryptedEnvelopeShape(raw: Record<string, unknown>): raw is Record<string, unknown> & {
  kdf: typeof BACKUP_KDF;
  iterations: number;
  salt: string;
  iv: string;
  ciphertext: string;
} {
  return (
    raw.kdf === BACKUP_KDF &&
    isValidIterationCount(raw.iterations) &&
    typeof raw.salt === "string" &&
    raw.salt.length > 0 &&
    typeof raw.iv === "string" &&
    raw.iv.length > 0 &&
    typeof raw.ciphertext === "string" &&
    raw.ciphertext.length > 0
  );
}

function validatePlaintextPayload(raw: unknown): BackupPayload {
  if (!isPlainRecord(raw)) {
    throw new BackupError("invalid_format", "Backup payload must be a JSON object.");
  }
  if (raw.format !== BACKUP_FORMAT) {
    throw new BackupError("invalid_format", "Invalid backup format identifier.");
  }
  if (typeof raw.version !== "number" || !Number.isInteger(raw.version)) {
    throw new BackupError("invalid_format", "Invalid backup version.");
  }
  if (raw.version !== BACKUP_VERSION) {
    throw new BackupError("unsupported_version", `Unsupported backup version: ${raw.version}`);
  }
  if (raw.encrypted !== false) {
    throw new BackupError("invalid_format", "Expected unencrypted backup payload.");
  }
  if (!Array.isArray(raw.accounts)) {
    throw new BackupError("invalid_format", "Backup accounts must be an array.");
  }

  const seenIds = new Set<string>();
  const accounts: FastmailAccount[] = [];
  for (const entry of raw.accounts) {
    const account = sanitizeAccount(entry);
    if (!account) {
      throw new BackupError("invalid_format", "Backup contains an invalid account entry.");
    }
    if (seenIds.has(account.id)) {
      account.id = crypto.randomUUID();
    }
    seenIds.add(account.id);
    accounts.push(account);
  }

  const settings = parseBackupSettings(raw.settings);
  const selectedRaw = typeof raw.selectedAccountId === "string" ? raw.selectedAccountId : null;
  const selectedAccountId =
    selectedRaw === ALL_ACCOUNTS_FILTER || accounts.some((acc) => acc.id === selectedRaw)
      ? selectedRaw
      : (accounts[0]?.id ?? null);

  const exportedAt = readNonEmptyString(raw.exportedAt) ?? new Date().toISOString();

  return {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: false,
    exportedAt,
    accounts,
    selectedAccountId,
    settings,
  };
}

/**
 * Exports accounts and settings as a pretty-printed JSON backup.
 * When a non-empty passphrase is provided, encrypts the payload with PBKDF2-SHA256 + AES-256-GCM.
 */
export async function exportBackup(
  data: {
    accounts: FastmailAccount[];
    selectedAccountId: string | null;
    settings: ExtensionSettings | BackupSettings;
  },
  passphrase?: string,
  iterations: number = DEFAULT_PBKDF2_ITERATIONS,
): Promise<string> {
  const payload: BackupPayload = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: false,
    exportedAt: new Date().toISOString(),
    accounts: data.accounts.map(cloneAccount),
    selectedAccountId: data.selectedAccountId,
    settings: extractBackupSettings(data.settings),
  };

  const serializedPayload = JSON.stringify(payload, null, 2);

  if (passphrase === undefined || passphrase.length === 0) {
    return serializedPayload;
  }

  if (!isValidIterationCount(iterations)) {
    throw new RangeError(
      `PBKDF2 iterations must be an integer between ${MIN_PBKDF2_ITERATIONS} and ${MAX_PBKDF2_ITERATIONS}.`,
    );
  }

  const salt = crypto.getRandomValues(new Uint8Array(SALT_BYTE_LENGTH));
  const iv = crypto.getRandomValues(new Uint8Array(IV_BYTE_LENGTH));
  const key = await deriveAesKey(passphrase, salt, iterations, "encrypt");
  const plaintextBytes = new TextEncoder().encode(serializedPayload);
  const cipherBuffer = await crypto.subtle.encrypt(
    { name: "AES-GCM", iv },
    key,
    plaintextBytes,
  );

  const envelope: EncryptedBackupEnvelope = {
    format: BACKUP_FORMAT,
    version: BACKUP_VERSION,
    encrypted: true,
    kdf: BACKUP_KDF,
    iterations,
    salt: bytesToBase64(salt),
    iv: bytesToBase64(iv),
    ciphertext: bytesToBase64(new Uint8Array(cipherBuffer)),
  };

  return JSON.stringify(envelope, null, 2);
}

/**
 * Fast synchronous check so UI can immediately detect whether input is a valid backup
 * and whether a passphrase is required before importing.
 */
export function inspectBackup(rawText: string): BackupInspection {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    return { valid: false, errorCode: "invalid_json" };
  }

  if (!isPlainRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    return { valid: false, errorCode: "invalid_format" };
  }

  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    return { valid: false, errorCode: "invalid_format" };
  }

  if (parsed.version !== BACKUP_VERSION) {
    return { valid: false, errorCode: "unsupported_version" };
  }

  if (parsed.encrypted === true) {
    if (!isValidEncryptedEnvelopeShape(parsed)) {
      return { valid: false, errorCode: "invalid_format" };
    }
    return { valid: true, encrypted: true };
  }

  if (parsed.encrypted === false) {
    if (!Array.isArray(parsed.accounts)) {
      return { valid: false, errorCode: "invalid_format" };
    }
    const inlineEmailHelper =
      isPlainRecord(parsed.settings) && parsed.settings.inlineEmailHelper === true;
    return {
      valid: true,
      encrypted: false,
      accountCount: parsed.accounts.length,
      inlineEmailHelper,
    };
  }

  return { valid: false, errorCode: "invalid_format" };
}

/**
 * Synchronously parses and strictly validates an unencrypted Masquerade backup JSON string.
 * Throws `BackupError` if the input is invalid, unsupported, or encrypted.
 */
export function parsePlaintextBackup(rawText: string): BackupPayload {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new BackupError("invalid_json", "Backup is not valid JSON.");
  }

  if (!isPlainRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    throw new BackupError("invalid_format", "Not a Masquerade backup file.");
  }

  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    throw new BackupError("invalid_format", "Invalid backup version.");
  }

  if (parsed.version !== BACKUP_VERSION) {
    throw new BackupError("unsupported_version", `Unsupported backup version: ${parsed.version}`);
  }

  if (parsed.encrypted !== false) {
    throw new BackupError("invalid_format", "Expected an unencrypted backup payload.");
  }

  return validatePlaintextPayload(parsed);
}

/**
 * Parses, optionally decrypts, and strictly validates a Masquerade backup JSON string.
 */
export async function parseBackup(rawText: string, passphrase?: string): Promise<BackupPayload> {
  let parsed: unknown;
  try {
    parsed = JSON.parse(rawText);
  } catch {
    throw new BackupError("invalid_json", "Backup is not valid JSON.");
  }

  if (!isPlainRecord(parsed) || parsed.format !== BACKUP_FORMAT) {
    throw new BackupError("invalid_format", "Not a Masquerade backup file.");
  }

  if (typeof parsed.version !== "number" || !Number.isInteger(parsed.version)) {
    throw new BackupError("invalid_format", "Invalid backup version.");
  }

  if (parsed.version !== BACKUP_VERSION) {
    throw new BackupError("unsupported_version", `Unsupported backup version: ${parsed.version}`);
  }

  if (parsed.encrypted === false) {
    return validatePlaintextPayload(parsed);
  }

  if (parsed.encrypted !== true || !isValidEncryptedEnvelopeShape(parsed)) {
    throw new BackupError("invalid_format", "Invalid encrypted backup envelope.");
  }

  if (passphrase === undefined || passphrase.length === 0) {
    throw new BackupError("passphrase_required", "A passphrase is required to decrypt this backup.");
  }

  let salt: Uint8Array<ArrayBuffer>;
  let iv: Uint8Array<ArrayBuffer>;
  let ciphertext: Uint8Array<ArrayBuffer>;
  try {
    salt = base64ToBytes(parsed.salt);
    iv = base64ToBytes(parsed.iv);
    ciphertext = base64ToBytes(parsed.ciphertext);
  } catch {
    throw new BackupError("decrypt_failed", "Failed to decode encrypted backup data.");
  }

  if (salt.byteLength === 0 || iv.byteLength !== IV_BYTE_LENGTH || ciphertext.byteLength === 0) {
    throw new BackupError("decrypt_failed", "Encrypted backup parameters are invalid.");
  }

  let decryptedText: string;
  try {
    const key = await deriveAesKey(passphrase, salt, parsed.iterations, "decrypt");
    const plainBuffer = await crypto.subtle.decrypt(
      { name: "AES-GCM", iv },
      key,
      ciphertext,
    );
    decryptedText = new TextDecoder().decode(plainBuffer);
  } catch {
    throw new BackupError("decrypt_failed", "Incorrect passphrase or corrupted backup.");
  }

  let inner: unknown;
  try {
    inner = JSON.parse(decryptedText);
  } catch {
    throw new BackupError("decrypt_failed", "Decrypted backup payload is not valid JSON.");
  }

  return validatePlaintextPayload(inner);
}

function accountIdentityKey(account: Pick<FastmailAccount, "jmapAccountId" | "username">): string {
  return `${account.jmapAccountId}\0${account.username}`;
}

/**
 * Merges incoming accounts into existing accounts matching by `(jmapAccountId, username)`.
 * - When `existing` is empty, preserves incoming order and IDs cleanly.
 * - When `existing` is non-empty, updates matching accounts in place (preserving `id` and `addedAt`)
 *   and appends new accounts.
 */
export function mergeAccounts(
  existing: FastmailAccount[],
  incoming: FastmailAccount[],
): { accounts: FastmailAccount[]; added: number; updated: number } {
  const result: FastmailAccount[] = existing.map(cloneAccount);
  const indexByKey = new Map<string, number>();
  const existingKeys = new Set<string>();
  const usedIds = new Set<string>();

  for (let i = 0; i < result.length; i += 1) {
    const account = result[i]!;
    const key = accountIdentityKey(account);
    indexByKey.set(key, i);
    existingKeys.add(key);
    usedIds.add(account.id);
  }

  const updatedExistingKeys = new Set<string>();
  let added = 0;

  for (const incomingRaw of incoming) {
    const inc = cloneAccount(incomingRaw);
    const key = accountIdentityKey(inc);
    const matchIndex = indexByKey.get(key);

    if (matchIndex !== undefined) {
      const prev = result[matchIndex]!;
      const merged: FastmailAccount = {
        ...prev,
        label: inc.label,
        apiToken: inc.apiToken,
        apiUrl: inc.apiUrl,
      };
      if (inc.defaultMaskDomain !== undefined) {
        merged.defaultMaskDomain = inc.defaultMaskDomain;
      }
      result[matchIndex] = merged;
      if (existingKeys.has(key)) {
        updatedExistingKeys.add(key);
      }
    } else {
      const id = usedIds.has(inc.id) ? crypto.randomUUID() : inc.id;
      usedIds.add(id);
      const nextAccount: FastmailAccount = {
        ...inc,
        id,
      };
      indexByKey.set(key, result.length);
      result.push(nextAccount);
      added += 1;
    }
  }

  return {
    accounts: result,
    added,
    updated: updatedExistingKeys.size,
  };
}

/**
 * Builds a dated backup filename: `masquerade-backup-YYYY-MM-DD.json`.
 */
export function buildBackupFilename(date: Date = new Date()): string {
  const isoDate = date.toISOString().slice(0, 10);
  return `masquerade-backup-${isoDate}.json`;
}
