import {
  useEffect,
  useMemo,
  useRef,
  useState,
  type ChangeEvent,
  type KeyboardEvent as ReactKeyboardEvent,
} from "react";
import {
  type ApplyBackupResponse,
  BackupError,
  type BackupErrorCode,
  type BackupPayload,
  buildBackupFilename,
  exportBackup,
  inspectBackup,
  parseBackup,
  parsePlaintextBackup,
} from "../../lib/backup";
import {
  getExecuteActionShortcut,
  getSyncAccountProvider,
  getSyncBrandName,
  isFirefox,
  openShortcutSettings,
  subscribeCommandShortcutChanges,
  supportsInlineShortcutRecording,
  updateExecuteActionShortcut,
} from "../../lib/browser";
import { t } from "../../lib/i18n";
import {
  hasInlineHostPermission,
  injectInlineHelperIntoActiveTab,
  removeInlineHostPermission,
  requestInlineHostPermission,
  syncInlineContentScript,
} from "../../lib/inlineHelper";
import {
  captureShortcutFromKeyboardEvent,
  formatShortcutLabel,
  getPressedModifierLabels,
  isMacPlatform,
  parseShortcutKeys,
} from "../../lib/shortcut";
import {
  applyBackupToStorage,
  clearChromeSyncData,
  disableChromeSync,
  enableChromeSync,
  hasChromeSyncData,
  updateSettings,
} from "../../lib/storage";
import type {
  DisplayMode,
  ExtensionSettings,
  FastmailAccount,
  StorageData,
} from "../../lib/types";
import { AccountForm } from "./AccountForm";
import { ArrowDownIcon, ArrowUpIcon, DragGripIcon } from "./Icons";

interface AccountsViewProps {
  accounts: FastmailAccount[];
  selectedAccountId: string | null;
  settings: ExtensionSettings;
  onUpdateSettings: (patch: Partial<ExtensionSettings>) => Promise<void>;
  onApplyStorageData: (
    data: StorageData,
    options?: { navigateToMasks?: boolean; needsInlinePermission?: boolean },
  ) => void;
  onSwitchDisplayMode: (mode: DisplayMode) => Promise<void>;
  onAddAccount: (account: Omit<FastmailAccount, "id" | "addedAt">) => Promise<void>;
  onRenameAccount: (accountId: string, label: string) => Promise<void>;
  onReorderAccounts: (fromIndex: number, toIndex: number) => Promise<void>;
  onRemoveAccount: (accountId: string) => Promise<void>;
  onBack: () => void;
}

interface BackupImportResult {
  data: StorageData;
  added: number;
  updated: number;
  needsInlinePermission: boolean;
}

function formatBackupErrorCode(code: BackupErrorCode): string {
  switch (code) {
    case "invalid_json":
      return t("errorBackupInvalidJson");
    case "invalid_format":
      return t("errorBackupInvalidFormat");
    case "unsupported_version":
      return t("errorBackupUnsupportedVersion");
    case "passphrase_required":
      return t("errorBackupPassphraseRequired");
    case "decrypt_failed":
      return t("errorBackupDecryptFailed");
    case "no_valid_accounts":
      return t("errorBackupNoValidAccounts");
  }
}

function formatBackupError(error: unknown): string {
  if (error instanceof BackupError) {
    return formatBackupErrorCode(error.code);
  }
  return error instanceof Error ? error.message : t("errorActionFailed");
}

function formatImportSuccess(added: number, updated: number): string {
  if (added > 0 && updated > 0) {
    return t("backupImportSuccessMixed", [String(added), String(updated)]);
  }
  if (added === 1) {
    return t("backupImportSuccessAddedOne");
  }
  if (added > 1) {
    return t("backupImportSuccessAdded", [String(added)]);
  }
  if (updated === 1) {
    return t("backupImportSuccessUpdatedOne");
  }
  if (updated > 1) {
    return t("backupImportSuccessUpdated", [String(updated)]);
  }
  return t("backupImportSuccessSettings");
}

function sendApplyBackupMessage(rawJson: string): Promise<ApplyBackupResponse | null> {
  if (typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function") {
    return Promise.resolve(null);
  }
  return new Promise((resolve) => {
    let settled = false;
    const finish = (value: ApplyBackupResponse | null) => {
      if (settled) return;
      settled = true;
      resolve(value);
    };
    const parseResponse = (response: unknown): ApplyBackupResponse | null =>
      response && typeof response === "object" && "ok" in response
        ? (response as ApplyBackupResponse)
        : null;

    try {
      const maybePromise = chrome.runtime.sendMessage(
        { type: "FME_APPLY_BACKUP", rawJson },
        (response: unknown) => {
          if (chrome.runtime.lastError) {
            finish(null);
            return;
          }
          finish(parseResponse(response));
        },
      ) as unknown;
      if (maybePromise && typeof (maybePromise as Promise<unknown>).then === "function") {
        void (maybePromise as Promise<unknown>).then(
          (response) => finish(parseResponse(response)),
          () => finish(null),
        );
      }
    } catch {
      finish(null);
    }
  });
}

interface BackupImportPanelProps {
  idPrefix: string;
  onImported: (result: BackupImportResult) => void;
}

function BackupImportPanel({ idPrefix, onImported }: BackupImportPanelProps) {
  const [rawText, setRawText] = useState("");
  const [passphrase, setPassphrase] = useState("");
  const [showPassphrase, setShowPassphrase] = useState(false);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const [success, setSuccess] = useState<{
    summary: string;
    needsInlinePermission: boolean;
  } | null>(null);

  const fileInputRef = useRef<HTMLInputElement>(null);
  const errorBannerRef = useRef<HTMLDivElement>(null);
  const hasInlinePermRef = useRef<boolean | null>(null);

  useEffect(() => {
    if (error) {
      errorBannerRef.current?.scrollIntoView({ behavior: "smooth", block: "nearest" });
    }
  }, [error]);

  useEffect(() => {
    let active = true;
    void hasInlineHostPermission().then((has) => {
      if (active) {
        hasInlinePermRef.current = has;
      }
    });
    return () => {
      active = false;
    };
  }, []);

  const trimmedRaw = rawText.trim();
  const inspection = useMemo(
    () => (trimmedRaw ? inspectBackup(trimmedRaw) : null),
    [trimmedRaw],
  );

  async function handleFileChange(event: ChangeEvent<HTMLInputElement>) {
    const file = event.target.files?.[0];
    event.target.value = "";
    if (!file) return;

    setError(null);
    setSuccess(null);
    setPassphrase("");
    setShowPassphrase(false);
    try {
      const content = await file.text();
      setRawText(content);
    } catch {
      setError(t("errorBackupReadFile"));
    }
  }

  async function handleImport() {
    if (!trimmedRaw) return;

    setError(null);
    setSuccess(null);

    // Request optional host permission synchronously in the click turn for plaintext
    // backups that have Email Field Helper enabled, while the user gesture is active.
    const shouldPromptInlineNow =
      inspection?.valid === true &&
      !inspection.encrypted &&
      inspection.inlineEmailHelper &&
      hasInlinePermRef.current === false;

    let preParsedPlaintext: BackupPayload | null = null;
    if (shouldPromptInlineNow) {
      try {
        preParsedPlaintext = parsePlaintextBackup(trimmedRaw);
      } catch (err) {
        setError(formatBackupError(err));
        return;
      }
    }

    // Browsers such as Firefox and Ladybird close toolbar popups as soon as the
    // native permissions.request() dialog takes focus. Hand off storage persistence
    // to the background worker synchronously BEFORE opening the prompt so the
    // imported accounts and settings survive popup teardown, while keeping
    // permissions.request() inside the same user-gesture turn.
    const bgApplyPromise = shouldPromptInlineNow ? sendApplyBackupMessage(trimmedRaw) : null;
    const inlinePermissionPromise = shouldPromptInlineNow ? requestInlineHostPermission() : null;

    setBusy(true);
    try {
      const [payload, promptedGrant, bgResponse] = await Promise.all([
        preParsedPlaintext
          ? Promise.resolve(preParsedPlaintext)
          : parseBackup(trimmedRaw, passphrase || undefined),
        inlinePermissionPromise ?? Promise.resolve<boolean | null>(null),
        bgApplyPromise ?? Promise.resolve<ApplyBackupResponse | null>(null),
      ]);
      const canEnableInline =
        promptedGrant !== null ? promptedGrant : await hasInlineHostPermission();
      if (canEnableInline) {
        hasInlinePermRef.current = true;
      }

      let result: BackupImportResult;
      if (bgResponse) {
        if (!bgResponse.ok) {
          throw bgResponse.errorCode
            ? new BackupError(bgResponse.errorCode, bgResponse.error)
            : new Error(bgResponse.error);
        }
        result = bgResponse.result;
        if (canEnableInline && !result.data.settings.inlineEmailHelper) {
          const nextSettings = await updateSettings({ inlineEmailHelper: true });
          result = {
            ...result,
            data: { ...result.data, settings: nextSettings },
            needsInlinePermission: false,
          };
        }
      } else {
        result = await applyBackupToStorage(payload, { canEnableInline });
      }

      if (result.data.settings.inlineEmailHelper) {
        void syncInlineContentScript(true).then(() => injectInlineHelperIntoActiveTab());
      }

      setRawText("");
      setPassphrase("");
      setShowPassphrase(false);
      setSuccess({
        summary: formatImportSuccess(result.added, result.updated),
        needsInlinePermission: result.needsInlinePermission,
      });
      onImported(result);
    } catch (err) {
      setError(formatBackupError(err));
    } finally {
      setBusy(false);
    }
  }

  const readyHint =
    inspection && inspection.valid
      ? inspection.encrypted
        ? t("backupEncryptedDetected")
        : inspection.accountCount === 0
          ? t("backupReadySettingsOnly")
          : inspection.accountCount === 1
            ? t("backupReadyAccountOne")
            : t("backupReadyAccounts", [String(inspection.accountCount)])
      : null;

  return (
    <div className="form">
      <div className="field">
        <div className="backup-import-header">
          <label htmlFor={`${idPrefix}-json`}>{t("backupPasteLabel")}</label>
          <input
            ref={fileInputRef}
            type="file"
            accept=".json,application/json"
            className="sr-only"
            tabIndex={-1}
            onChange={(e) => void handleFileChange(e)}
          />
          <button
            type="button"
            className="btn-secondary backup-file-btn"
            disabled={busy}
            onClick={() => fileInputRef.current?.click()}
          >
            {t("backupChooseFileButton")}
          </button>
        </div>

        <textarea
          id={`${idPrefix}-json`}
          className="input backup-textarea"
          rows={3}
          spellCheck={false}
          placeholder={t("backupPastePlaceholder")}
          value={rawText}
          aria-invalid={inspection !== null && !inspection.valid}
          disabled={busy}
          onChange={(e) => {
            setRawText(e.target.value);
            setError(null);
            setSuccess(null);
          }}
        />

        {inspection && !inspection.valid && (
          <span className="field-error" role="alert">
            {formatBackupErrorCode(inspection.errorCode)}
          </span>
        )}
        {readyHint && <span className="field-hint">{readyHint}</span>}
      </div>

      {inspection?.valid && inspection.encrypted && (
        <div className="field">
          <label htmlFor={`${idPrefix}-passphrase`}>{t("backupImportPassphraseLabel")}</label>
          <div className="input-row">
            <input
              id={`${idPrefix}-passphrase`}
              className="input"
              type={showPassphrase ? "text" : "password"}
              autoComplete="current-password"
              placeholder={t("backupImportPassphrasePlaceholder")}
              value={passphrase}
              disabled={busy}
              onChange={(e) => {
                setPassphrase(e.target.value);
                setError(null);
              }}
              onKeyDown={(e) => {
                if (e.key === "Enter") {
                  e.preventDefault();
                  void handleImport();
                }
              }}
            />
            <button
              type="button"
              className="btn-secondary"
              aria-pressed={showPassphrase}
              aria-label={showPassphrase ? t("hidePassphraseAria") : t("showPassphraseAria")}
              onClick={() => setShowPassphrase((v) => !v)}
              disabled={busy}
            >
              {showPassphrase ? t("hide") : t("show")}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div ref={errorBannerRef} className="banner error" role="alert">
          {error}
        </div>
      )}

      {success && (
        <div className="banner success" role="status">
          <div className="banner-body">
            <span>{success.summary}</span>
            {success.needsInlinePermission && (
              <span>{t("backupImportInlinePermissionNote")}</span>
            )}
          </div>
        </div>
      )}

      <div className="form-actions">
        <button
          type="button"
          className="btn-primary"
          disabled={busy || !inspection?.valid}
          onClick={() => void handleImport()}
        >
          {busy ? t("backupImporting") : t("backupImportButton")}
        </button>
      </div>
    </div>
  );
}

export function AccountsView({
  accounts,
  selectedAccountId,
  settings,
  onUpdateSettings,
  onApplyStorageData,
  onSwitchDisplayMode,
  onAddAccount,
  onRenameAccount,
  onReorderAccounts,
  onRemoveAccount,
  onBack,
}: AccountsViewProps) {
  const [editingId, setEditingId] = useState<string | null>(null);
  const [draftLabel, setDraftLabel] = useState("");
  const [confirmRemoveId, setConfirmRemoveId] = useState<string | null>(null);
  const [dragIndex, setDragIndex] = useState<number | null>(null);
  const [dropIndex, setDropIndex] = useState<number | null>(null);
  const [shortcut, setShortcut] = useState("");
  const [recordingShortcut, setRecordingShortcut] = useState(false);
  const [shortcutBusy, setShortcutBusy] = useState(false);
  const [shortcutPreviewModifiers, setShortcutPreviewModifiers] = useState<string[]>([]);
  const [shortcutError, setShortcutError] = useState<string | null>(null);
  const [inlinePermissionNote, setInlinePermissionNote] = useState<string | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);

  const [hasSyncData, setHasSyncData] = useState(false);
  const [syncBusy, setSyncBusy] = useState(false);
  const [syncStatus, setSyncStatus] = useState<string | null>(null);
  const [syncError, setSyncError] = useState<string | null>(null);
  const [confirmClearSync, setConfirmClearSync] = useState(false);

  const [backupTab, setBackupTab] = useState<"export" | "import">("export");
  const [exportPassphrase, setExportPassphrase] = useState("");
  const [showExportPassphrase, setShowExportPassphrase] = useState(false);
  const [exportBusyAction, setExportBusyAction] = useState<"download" | "copy" | null>(null);
  const exportBusy = exportBusyAction !== null;
  const [exportCopied, setExportCopied] = useState(false);
  const [exportError, setExportError] = useState<string | null>(null);

  const [showAddAccount, setShowAddAccount] = useState(false);

  const syncBrand = getSyncBrandName();
  const syncProvider = getSyncAccountProvider();
  const isMac = useMemo(() => isMacPlatform(), []);
  const canRecordShortcutInline = supportsInlineShortcutRecording();
  const shortcutCaptureRef = useRef<HTMLDivElement | null>(null);

  const exportCopyTimerRef = useRef<number | null>(null);
  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;

  useEffect(() => {
    return () => {
      if (exportCopyTimerRef.current !== null) {
        window.clearTimeout(exportCopyTimerRef.current);
      }
    };
  }, []);

  useEffect(() => {
    let cancelled = false;

    async function loadShortcut() {
      const value = await getExecuteActionShortcut();
      if (!cancelled) {
        setShortcut(value);
      }
    }

    void loadShortcut();
    const handleFocus = () => {
      void loadShortcut();
    };
    window.addEventListener("focus", handleFocus);
    const unsubscribeChanges = subscribeCommandShortcutChanges(() => {
      void loadShortcut();
    });
    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleFocus);
      unsubscribeChanges();
    };
  }, []);

  useEffect(() => {
    if (!recordingShortcut) return;
    shortcutCaptureRef.current?.focus();
  }, [recordingShortcut]);

  useEffect(() => {
    let cancelled = false;
    void hasChromeSyncData().then((exists) => {
      if (!cancelled) {
        setHasSyncData(exists);
      }
    });
    return () => {
      cancelled = true;
    };
  }, [settings.chromeSyncEnabled, accounts.length]);

  useEffect(() => {
    if (
      !settings.inlineEmailHelper ||
      typeof chrome === "undefined" ||
      typeof chrome.permissions?.contains !== "function"
    ) {
      return;
    }

    let cancelled = false;
    void hasInlineHostPermission().then((granted) => {
      if (cancelled || granted) return;
      void onUpdateSettingsRef.current({ inlineEmailHelper: false });
      void syncInlineContentScript(false);
    });
    return () => {
      cancelled = true;
    };
  }, [settings.inlineEmailHelper]);

  useEffect(() => {
    if (!recordingShortcut && confirmRemoveId === null && !confirmClearSync && !showAddAccount) {
      return;
    }
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (recordingShortcut) {
        setRecordingShortcut(false);
        setShortcutPreviewModifiers([]);
        setShortcutError(null);
      } else if (confirmRemoveId !== null) {
        setConfirmRemoveId(null);
      } else if (confirmClearSync) {
        setConfirmClearSync(false);
      } else if (showAddAccount) {
        setShowAddAccount(false);
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [recordingShortcut, confirmRemoveId, confirmClearSync, showAddAccount]);

  function cancelShortcutRecording() {
    setRecordingShortcut(false);
    setShortcutPreviewModifiers([]);
    setShortcutError(null);
  }

  function handleOpenShortcuts() {
    if (canRecordShortcutInline) {
      setShortcutError(null);
      setShortcutPreviewModifiers([]);
      setRecordingShortcut(true);
      return;
    }
    void openShortcutSettings();
  }

  async function applyRecordedShortcut(nextShortcut: string) {
    setShortcutBusy(true);
    setShortcutError(null);
    setShortcutPreviewModifiers([]);
    try {
      await updateExecuteActionShortcut(nextShortcut);
      const updated = await getExecuteActionShortcut();
      setShortcut(updated || nextShortcut);
      setRecordingShortcut(false);
    } catch {
      setShortcutError(t("shortcutUpdateError"));
      shortcutCaptureRef.current?.focus();
    } finally {
      setShortcutBusy(false);
    }
  }

  async function handleClearShortcut() {
    setShortcutBusy(true);
    setShortcutError(null);
    setShortcutPreviewModifiers([]);
    try {
      await updateExecuteActionShortcut("");
      const updated = await getExecuteActionShortcut();
      setShortcut(updated);
      setRecordingShortcut(false);
    } catch {
      setShortcutError(t("shortcutUpdateError"));
    } finally {
      setShortcutBusy(false);
    }
  }

  function handleShortcutKeyDown(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (event.key === "Tab") {
      return;
    }
    event.preventDefault();
    event.stopPropagation();
    if (shortcutBusy) {
      return;
    }

    const result = captureShortcutFromKeyboardEvent(event, isMac);
    if (result.kind === "ignore") {
      setShortcutPreviewModifiers(getPressedModifierLabels(event, isMac));
      return;
    }
    if (result.kind === "cancel") {
      cancelShortcutRecording();
      return;
    }
    if (result.kind === "invalid") {
      setShortcutPreviewModifiers([]);
      setShortcutError(t("shortcutInvalidHint"));
      return;
    }
    void applyRecordedShortcut(result.shortcut);
  }

  function handleShortcutKeyUp(event: ReactKeyboardEvent<HTMLDivElement>) {
    if (shortcutBusy) return;
    setShortcutPreviewModifiers(getPressedModifierLabels(event, isMac));
  }

  async function handleToggleInlineHelper(checked: boolean) {
    setInlinePermissionNote(null);
    setInlineBusy(true);
    try {
      if (checked) {
        const granted = await requestInlineHostPermission();
        if (!granted) {
          setInlinePermissionNote(t("siteAccessNotGranted"));
          if (settings.inlineEmailHelper) {
            await onUpdateSettings({ inlineEmailHelper: false });
          }
          return;
        }
        await onUpdateSettings({ inlineEmailHelper: true });
        await syncInlineContentScript(true);
        void injectInlineHelperIntoActiveTab();
      } else {
        await onUpdateSettings({ inlineEmailHelper: false });
        await syncInlineContentScript(false);
        await removeInlineHostPermission();
      }
    } finally {
      setInlineBusy(false);
    }
  }

  async function handleToggleChromeSync(checked: boolean) {
    setSyncStatus(null);
    setSyncError(null);
    setConfirmClearSync(false);
    setSyncBusy(true);
    try {
      if (checked) {
        const canEnableInline = await hasInlineHostPermission();
        const result = await enableChromeSync({ canEnableInline });
        if (result.data.settings.inlineEmailHelper) {
          void syncInlineContentScript(true).then(() => injectInlineHelperIntoActiveTab());
        }
        onApplyStorageData(result.data, {
          needsInlinePermission: result.needsInlinePermission,
        });
        setHasSyncData(await hasChromeSyncData());
        if (result.pulledCount > 0) {
          setSyncStatus(
            result.pulledCount === 1
              ? t("chromeSyncStatusImportedOne", [syncBrand])
              : t("chromeSyncStatusImported", [String(result.pulledCount), syncBrand]),
          );
        } else if (result.pushedCount > 0) {
          setSyncStatus(
            result.pushedCount === 1
              ? t("chromeSyncStatusSyncedOne")
              : t("chromeSyncStatusSynced", [String(result.pushedCount)]),
          );
        } else {
          setSyncStatus(t("chromeSyncStatusEnabled", [syncBrand]));
        }
      } else {
        const nextSettings = await disableChromeSync();
        onApplyStorageData({ accounts, selectedAccountId, settings: nextSettings });
        setHasSyncData(await hasChromeSyncData());
        setSyncStatus(t("chromeSyncStatusDisabled", [syncBrand]));
      }
    } catch {
      setSyncError(t("chromeSyncError", [syncBrand]));
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleClearChromeSync() {
    setSyncStatus(null);
    setSyncError(null);
    setConfirmClearSync(false);
    setSyncBusy(true);
    try {
      await clearChromeSyncData();
      if (settings.chromeSyncEnabled) {
        const nextSettings = await disableChromeSync();
        onApplyStorageData({ accounts, selectedAccountId, settings: nextSettings });
      }
      setHasSyncData(false);
      setSyncStatus(t("chromeSyncStatusCleared", [syncBrand]));
    } catch {
      setSyncError(t("chromeSyncError", [syncBrand]));
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleOnboardingEnableSync() {
    setSyncStatus(null);
    setSyncError(null);
    setSyncBusy(true);
    try {
      const canEnableInline = await hasInlineHostPermission();
      const result = await enableChromeSync({ canEnableInline });
      if (result.data.settings.inlineEmailHelper) {
        void syncInlineContentScript(true).then(() => injectInlineHelperIntoActiveTab());
      }
      setHasSyncData(await hasChromeSyncData());
      onApplyStorageData(result.data, {
        navigateToMasks: result.data.accounts.length > 0,
        needsInlinePermission: result.needsInlinePermission,
      });
      if (result.data.accounts.length === 0) {
        setSyncStatus(t("onboardingSyncEmpty", [syncBrand]));
      }
    } catch {
      setSyncError(t("chromeSyncError", [syncBrand]));
    } finally {
      setSyncBusy(false);
    }
  }

  async function handleDownloadBackup() {
    setExportError(null);
    setExportBusyAction("download");
    try {
      const json = await exportBackup(
        { accounts, selectedAccountId, settings },
        exportPassphrase || undefined,
      );
      const blob = new Blob([json], { type: "application/json" });
      const url = URL.createObjectURL(blob);
      const anchor = document.createElement("a");
      anchor.href = url;
      anchor.download = buildBackupFilename();
      document.body.appendChild(anchor);
      anchor.click();
      anchor.remove();
      window.setTimeout(() => URL.revokeObjectURL(url), 1000);
    } catch (err) {
      setExportError(formatBackupError(err));
    } finally {
      setExportBusyAction(null);
    }
  }

  async function handleCopyBackup() {
    setExportError(null);
    setExportBusyAction("copy");
    try {
      const json = await exportBackup(
        { accounts, selectedAccountId, settings },
        exportPassphrase || undefined,
      );
      await navigator.clipboard.writeText(json);
      setExportCopied(true);
      if (exportCopyTimerRef.current !== null) {
        window.clearTimeout(exportCopyTimerRef.current);
      }
      exportCopyTimerRef.current = window.setTimeout(() => {
        setExportCopied(false);
      }, 1800);
    } catch (err) {
      setExportError(formatBackupError(err));
    } finally {
      setExportBusyAction(null);
    }
  }

  async function handleAddFromSettings(account: Omit<FastmailAccount, "id" | "addedAt">) {
    await onAddAccount(account);
    setShowAddAccount(false);
  }

  function handleSettingsImported(result: BackupImportResult) {
    onApplyStorageData(result.data, {
      navigateToMasks: false,
      needsInlinePermission: result.needsInlinePermission,
    });
    if (result.data.settings.chromeSyncEnabled) {
      void hasChromeSyncData().then(setHasSyncData);
    }
  }

  function handleOnboardingImported(result: BackupImportResult) {
    onApplyStorageData(result.data, {
      navigateToMasks: result.data.accounts.length > 0,
      needsInlinePermission: result.needsInlinePermission,
    });
  }

  async function saveRename(accountId: string) {
    if (draftLabel.trim()) {
      await onRenameAccount(accountId, draftLabel.trim());
    }
    setEditingId(null);
  }

  const preferencesContent = (
    <>
      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-title">{t("settingAppearanceTitle")}</div>
          <div className="setting-desc">{t("settingAppearanceDesc")}</div>
        </div>
        <div className="segmented" role="group" aria-label={t("settingAppearanceAria")}>
          {(
            [
              ["system", t("themeAuto")],
              ["light", t("themeLight")],
              ["dark", t("themeDark")],
            ] as const
          ).map(([value, label]) => (
            <button
              key={value}
              type="button"
              aria-pressed={settings.theme === value}
              className={`segmented-btn${settings.theme === value ? " active" : ""}`}
              onClick={() => void onUpdateSettings({ theme: value })}
            >
              {label}
            </button>
          ))}
        </div>
      </div>

      <div className="setting-divider" />

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-title">{t("settingDisplayStyleTitle")}</div>
          <div className="setting-desc">{t("settingDisplayStyleDesc")}</div>
        </div>
        <div className="segmented" role="group" aria-label={t("settingDisplayStyleAria")}>
          <button
            type="button"
            aria-pressed={settings.displayMode === "sidepanel"}
            className={`segmented-btn${settings.displayMode === "sidepanel" ? " active" : ""}`}
            onClick={() => void onSwitchDisplayMode("sidepanel")}
          >
            {t("displayModeSidePanel")}
          </button>
          <button
            type="button"
            aria-pressed={settings.displayMode === "popup"}
            className={`segmented-btn${settings.displayMode === "popup" ? " active" : ""}`}
            onClick={() => void onSwitchDisplayMode("popup")}
          >
            {t("displayModeFloating")}
          </button>
        </div>
      </div>

      <div className="setting-divider" />

      <div className="setting-group">
        <div className="setting-row">
          <div className="setting-info">
            <div className="setting-title">{t("settingShortcutTitle")}</div>
            <div className="setting-desc">{t("settingShortcutDesc")}</div>
          </div>
          {!recordingShortcut && (
            <div className="shortcut-controls">
              {shortcut ? (
                <>
                  <span className="shortcut-keys" aria-hidden="true">
                    {parseShortcutKeys(shortcut, { isMac }).map((key, i) => (
                      <kbd key={`${key}-${i}`} className="shortcut-key">
                        {key}
                      </kbd>
                    ))}
                  </span>
                  <button
                    type="button"
                    className="btn-ghost shortcut-edit-btn"
                    aria-label={t("editShortcutAria", [
                      formatShortcutLabel(shortcut, { isMac }) || shortcut,
                    ])}
                    onClick={handleOpenShortcuts}
                  >
                    {t("edit")}
                  </button>
                </>
              ) : (
                <button
                  type="button"
                  className="btn-secondary shortcut-btn"
                  onClick={handleOpenShortcuts}
                >
                  {t("setShortcut")}
                </button>
              )}
            </div>
          )}
        </div>
        {recordingShortcut && (
          <div className="shortcut-recorder-wrap">
            <div className="shortcut-recorder-row">
              <div
                ref={shortcutCaptureRef}
                role="textbox"
                aria-readonly="true"
                aria-label={t("shortcutCaptureAria")}
                aria-busy={shortcutBusy || undefined}
                tabIndex={0}
                className={`shortcut-capture${shortcutError ? " invalid" : ""}`}
                onKeyDown={handleShortcutKeyDown}
                onKeyUp={handleShortcutKeyUp}
                onBlur={() => setShortcutPreviewModifiers([])}
              >
                {shortcutPreviewModifiers.length > 0 ? (
                  <span className="shortcut-keys" aria-hidden="true">
                    {shortcutPreviewModifiers.map((modifier, i) => (
                      <kbd key={`${modifier}-${i}`} className="shortcut-key">
                        {modifier}
                      </kbd>
                    ))}
                    <span className="shortcut-capture-ellipsis">…</span>
                  </span>
                ) : (
                  <span className="shortcut-capture-placeholder">{t("shortcutPressPrompt")}</span>
                )}
              </div>
              {shortcut && (
                <button
                  type="button"
                  className="btn-ghost shortcut-action-btn"
                  disabled={shortcutBusy}
                  onClick={() => void handleClearShortcut()}
                >
                  {t("shortcutClear")}
                </button>
              )}
              <button
                type="button"
                className="btn-ghost shortcut-action-btn"
                disabled={shortcutBusy}
                onClick={cancelShortcutRecording}
              >
                {t("cancel")}
              </button>
            </div>
            {shortcutError && (
              <div className="setting-status-note shortcut-error" role="status">
                {shortcutError}
              </div>
            )}
          </div>
        )}
      </div>

      <div className="setting-divider" />

      <div className="setting-group">
        <label className="setting-row toggle-row">
          <div className="setting-info">
            <div className="setting-title">{t("settingInlineHelperTitle")}</div>
            <div className="setting-desc">{t("settingInlineHelperDesc")}</div>
            {inlinePermissionNote && (
              <div className="setting-status-note" role="status">
                {inlinePermissionNote}
              </div>
            )}
          </div>
          <input
            type="checkbox"
            role="switch"
            className="toggle-checkbox"
            checked={settings.inlineEmailHelper}
            disabled={inlineBusy}
            onChange={(e) => void handleToggleInlineHelper(e.target.checked)}
          />
        </label>

        {settings.inlineEmailHelper && (
          <label className="setting-row toggle-row setting-subrow">
            <div className="setting-info">
              <div className="setting-title">{t("settingInlineExistingTitle")}</div>
              <div className="setting-desc">{t("settingInlineExistingDesc")}</div>
            </div>
            <input
              type="checkbox"
              role="switch"
              className="toggle-checkbox"
              checked={settings.inlineShowExisting}
              onChange={(e) => void onUpdateSettings({ inlineShowExisting: e.target.checked })}
            />
          </label>
        )}
      </div>

      <div className="setting-divider" />

      <label className="setting-row toggle-row">
        <div className="setting-info">
          <div className="setting-title">{t("settingAutoPrefixTitle")}</div>
          <div className="setting-desc">{t("settingAutoPrefixDesc")}</div>
        </div>
        <input
          type="checkbox"
          role="switch"
          className="toggle-checkbox"
          checked={settings.autoPrefixAddresses}
          onChange={(e) => void onUpdateSettings({ autoPrefixAddresses: e.target.checked })}
        />
      </label>

      <div className="setting-divider" />

      <label className="setting-row toggle-row">
        <div className="setting-info">
          <div className="setting-title">{t("settingSiteIconsTitle")}</div>
          <div className="setting-desc">
            {t(isFirefox() ? "settingSiteIconsDescFirefox" : "settingSiteIconsDesc")}
          </div>
        </div>
        <input
          type="checkbox"
          role="switch"
          className="toggle-checkbox"
          checked={settings.remoteFaviconFallback}
          onChange={(e) => void onUpdateSettings({ remoteFaviconFallback: e.target.checked })}
        />
      </label>
    </>
  );

  if (accounts.length === 0) {
    return (
      <>
        <div className="card">
          <h2 className="section-title" style={{ marginBottom: 8 }}>
            {t("connectFastmailHeading")}
          </h2>
          <AccountForm onAdded={onAddAccount} submitLabel={t("connectFastmailButton")} />
        </div>

        <details
          className="card prefs-disclosure"
          onToggle={(e) => {
            if (e.currentTarget.open) {
              e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
          }}
        >
          <summary className="prefs-summary">{t("onboardingTransferSummary")}</summary>
          <div className="prefs-disclosure-body onboarding-transfer-body">
            <div className="onboarding-sync-row">
              <div className="setting-row">
                <div className="setting-info">
                  <div className="setting-title">{t("settingChromeSyncTitle", [syncBrand])}</div>
                  <div className="setting-desc">
                    {t("settingChromeSyncDesc", [syncBrand, syncProvider])}
                  </div>
                </div>
                <button
                  type="button"
                  className="btn-secondary"
                  disabled={syncBusy}
                  onClick={() => void handleOnboardingEnableSync()}
                >
                  {t("onboardingSyncButton", [syncBrand])}
                </button>
              </div>
              {syncStatus && (
                <div className="setting-status-note" role="status">
                  {syncStatus}
                </div>
              )}
              {syncError && (
                <div className="field-error" role="alert">
                  {syncError}
                </div>
              )}
            </div>

            <div className="setting-divider" />

            <BackupImportPanel
              idPrefix="onboarding-import"
              onImported={handleOnboardingImported}
            />
          </div>
        </details>

        <details
          className="card prefs-disclosure"
          onToggle={(e) => {
            if (e.currentTarget.open) {
              e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
          }}
        >
          <summary className="prefs-summary">{t("displayPrivacyPrefsSummary")}</summary>
          <div className="settings-card prefs-disclosure-body">{preferencesContent}</div>
        </details>
      </>
    );
  }

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">{t("settingsAndAccountsHeading")}</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          {t("done")}
        </button>
      </div>

      <div className="card settings-card">{preferencesContent}</div>

      <div className="section-header">
        <h2 className="section-title">{t("syncAndBackupHeading")}</h2>
      </div>

      <div className="card settings-card sync-backup-card">
        <div className="setting-group">
          <label className="setting-row toggle-row">
            <div className="setting-info">
              <div className="setting-title">{t("settingChromeSyncTitle", [syncBrand])}</div>
              <div className="setting-desc">
                {t("settingChromeSyncDesc", [syncBrand, syncProvider])}
              </div>
              {syncStatus && (
                <div className="setting-status-note" role="status">
                  {syncStatus}
                </div>
              )}
              {syncError && (
                <div className="field-error" role="alert">
                  {syncError}
                </div>
              )}
            </div>
            <input
              type="checkbox"
              role="switch"
              className="toggle-checkbox"
              checked={settings.chromeSyncEnabled}
              disabled={syncBusy}
              onChange={(e) => void handleToggleChromeSync(e.target.checked)}
            />
          </label>

          {hasSyncData &&
            (confirmClearSync ? (
              <div className="confirm-bar">
                <span>{t("chromeSyncClearConfirm", [syncBrand])}</span>
                <div className="mask-actions-right">
                  <button
                    type="button"
                    className="btn-ghost"
                    disabled={syncBusy}
                    onClick={() => setConfirmClearSync(false)}
                  >
                    {t("cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn-danger"
                    disabled={syncBusy}
                    onClick={() => void handleClearChromeSync()}
                  >
                    {t("chromeSyncClearConfirmButton")}
                  </button>
                </div>
              </div>
            ) : (
              <div className="sync-clear-row">
                <button
                  type="button"
                  className="btn-ghost danger sync-clear-btn"
                  disabled={syncBusy}
                  onClick={() => setConfirmClearSync(true)}
                >
                  {t("chromeSyncClearButton")}
                </button>
              </div>
            ))}
        </div>

        <details
          className="prefs-disclosure backup-disclosure"
          onToggle={(e) => {
            if (e.currentTarget.open) {
              e.currentTarget.scrollIntoView({ behavior: "smooth", block: "nearest" });
            }
          }}
        >
          <summary className="prefs-summary">{t("backupDisclosureSummary")}</summary>
          <div className="backup-disclosure-body">
            <div className="segmented backup-segmented" role="group" aria-label={t("backupModeAria")}>
              <button
                type="button"
                aria-pressed={backupTab === "export"}
                className={`segmented-btn${backupTab === "export" ? " active" : ""}`}
                onClick={() => {
                  setBackupTab("export");
                  setExportError(null);
                }}
              >
                {t("backupTabExport")}
              </button>
              <button
                type="button"
                aria-pressed={backupTab === "import"}
                className={`segmented-btn${backupTab === "import" ? " active" : ""}`}
                onClick={() => setBackupTab("import")}
              >
                {t("backupTabImport")}
              </button>
            </div>

            {backupTab === "export" ? (
              <div className="form">
                <div className="field">
                  <label htmlFor="settings-export-passphrase">
                    {t("backupExportPassphraseLabel")}
                  </label>
                  <div className="input-row">
                    <input
                      id="settings-export-passphrase"
                      className="input"
                      type={showExportPassphrase ? "text" : "password"}
                      autoComplete="new-password"
                      placeholder={t("backupExportPassphrasePlaceholder")}
                      value={exportPassphrase}
                      disabled={exportBusy}
                      onChange={(e) => {
                        setExportPassphrase(e.target.value);
                        setExportError(null);
                      }}
                    />
                    <button
                      type="button"
                      className="btn-secondary"
                      aria-pressed={showExportPassphrase}
                      aria-label={
                        showExportPassphrase ? t("hidePassphraseAria") : t("showPassphraseAria")
                      }
                      onClick={() => setShowExportPassphrase((v) => !v)}
                      disabled={exportBusy}
                    >
                      {showExportPassphrase ? t("hide") : t("show")}
                    </button>
                  </div>
                  <span className="field-hint">
                    {exportPassphrase.length > 0
                      ? t("backupExportEncryptedHint")
                      : t("backupExportPlaintextWarning")}
                  </span>
                </div>

                {exportError && (
                  <div className="banner error" role="alert">
                    {exportError}
                  </div>
                )}

                <div className="backup-actions">
                  <button
                    type="button"
                    className="btn-primary"
                    disabled={exportBusy}
                    onClick={() => void handleDownloadBackup()}
                  >
                    {exportBusyAction === "download" && exportPassphrase.length > 0
                      ? t("backupExporting")
                      : t("backupDownloadButton")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    disabled={exportBusy}
                    onClick={() => void handleCopyBackup()}
                  >
                    {exportBusyAction === "copy" && exportPassphrase.length > 0
                      ? t("backupExporting")
                      : exportCopied
                        ? t("copied")
                        : t("backupCopyButton")}
                  </button>
                </div>
              </div>
            ) : (
              <BackupImportPanel
                idPrefix="settings-import"
                onImported={handleSettingsImported}
              />
            )}
          </div>
        </details>
      </div>

      <div className="section-header">
        <h2 className="section-title">{t("fastmailAccountsHeading", [String(accounts.length)])}</h2>
        {accounts.length > 1 && <span className="field-hint">{t("reorderHint")}</span>}
      </div>
      <div className="mask-list">
        {accounts.map((account, index) => {
          const isEditing = editingId === account.id;
          const isConfirming = confirmRemoveId === account.id;
          const canDrag = accounts.length > 1 && !isEditing;
          const isDropTarget = dropIndex === index && dragIndex !== null && dragIndex !== index;

          return (
            <div
              key={account.id}
              className={`account-row${isDropTarget ? " drop-target" : ""}${dragIndex === index ? " dragging" : ""}`}
              draggable={canDrag}
              onDragStart={(e) => {
                if (!canDrag) return;
                setDragIndex(index);
                e.dataTransfer.effectAllowed = "move";
              }}
              onDragOver={(e) => {
                if (dragIndex === null) return;
                e.preventDefault();
                e.dataTransfer.dropEffect = "move";
                setDropIndex(index);
              }}
              onDragLeave={() => {
                setDropIndex((curr) => (curr === index ? null : curr));
              }}
              onDrop={(e) => {
                e.preventDefault();
                if (dragIndex !== null && dragIndex !== index) {
                  void onReorderAccounts(dragIndex, index);
                }
                setDragIndex(null);
                setDropIndex(null);
              }}
              onDragEnd={() => {
                setDragIndex(null);
                setDropIndex(null);
              }}
            >
              {isEditing ? (
                <div className="input-row">
                  <input
                    className="input"
                    aria-label={t("accountNameAria", [account.username])}
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveRename(account.id);
                      if (e.key === "Escape") {
                        e.preventDefault();
                        e.stopPropagation();
                        setEditingId(null);
                      }
                    }}
                    autoFocus
                  />
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setEditingId(null)}
                  >
                    {t("cancel")}
                  </button>
                  <button
                    type="button"
                    className="btn-primary"
                    onClick={() => void saveRename(account.id)}
                  >
                    {t("save")}
                  </button>
                </div>
              ) : (
                <div className="account-row-top">
                  <div className="account-identity">
                    {accounts.length > 1 && (
                      <span className="drag-handle" title={t("dragToReorder")} aria-hidden="true">
                        <DragGripIcon size={14} />
                      </span>
                    )}
                    <div className="account-identity-text">
                      <div className="account-name" title={account.label}>
                        {account.label}
                      </div>
                      <div className="account-sub" title={account.username}>
                        {account.username}
                      </div>
                    </div>
                  </div>
                  <div className="mask-actions-right">
                    {accounts.length > 1 && (
                      <>
                        <button
                          type="button"
                          className="btn-ghost"
                          title={t("moveUp")}
                          aria-label={t("moveAccountUpAria", [account.label])}
                          disabled={index === 0}
                          onClick={() => void onReorderAccounts(index, index - 1)}
                        >
                          <ArrowUpIcon size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          title={t("moveDown")}
                          aria-label={t("moveAccountDownAria", [account.label])}
                          disabled={index === accounts.length - 1}
                          onClick={() => void onReorderAccounts(index, index + 1)}
                        >
                          <ArrowDownIcon size={14} />
                        </button>
                      </>
                    )}
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => {
                        setEditingId(account.id);
                        setDraftLabel(account.label);
                        setConfirmRemoveId(null);
                      }}
                    >
                      {t("rename")}
                    </button>
                    <button
                      type="button"
                      className="btn-ghost danger"
                      onClick={() => setConfirmRemoveId(account.id)}
                    >
                      {t("remove")}
                    </button>
                  </div>
                </div>
              )}

              {isConfirming && (
                <div className="confirm-bar">
                  <span>{t("confirmRemoveAccount")}</span>
                  <div className="mask-actions-right">
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setConfirmRemoveId(null)}
                    >
                      {t("cancel")}
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => {
                        setConfirmRemoveId(null);
                        void onRemoveAccount(account.id);
                      }}
                    >
                      {t("remove")}
                    </button>
                  </div>
                </div>
              )}
            </div>
          );
        })}
      </div>

      {showAddAccount ? (
        <div className="card">
          <h2 className="section-title" style={{ marginBottom: 8 }}>
            {t("addAnotherAccountHeading")}
          </h2>
          <AccountForm
            onAdded={handleAddFromSettings}
            onCancel={() => setShowAddAccount(false)}
            submitLabel={t("addAccountButton")}
          />
        </div>
      ) : (
        <button
          type="button"
          className="btn-secondary add-account-btn"
          onClick={() => setShowAddAccount(true)}
        >
          {t("addAccountAction")}
        </button>
      )}
    </>
  );
}
