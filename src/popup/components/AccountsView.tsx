import { useEffect, useRef, useState } from "react";
import { t } from "../../lib/i18n";
import {
  hasInlineHostPermission,
  injectInlineHelperIntoActiveTab,
  removeInlineHostPermission,
  requestInlineHostPermission,
  syncInlineContentScript,
} from "../../lib/inlineHelper";
import { parseShortcutKeys } from "../../lib/shortcut";
import type { DisplayMode, ExtensionSettings, FastmailAccount } from "../../lib/types";
import { AccountForm } from "./AccountForm";
import { ArrowDownIcon, ArrowUpIcon, DragGripIcon } from "./Icons";
import { renderLocalizedSlots } from "./LocalizedMessage";

interface AccountsViewProps {
  accounts: FastmailAccount[];
  settings: ExtensionSettings;
  onUpdateSettings: (patch: Partial<ExtensionSettings>) => Promise<void>;
  onSwitchDisplayMode: (mode: DisplayMode) => Promise<void>;
  onAddAccount: (account: Omit<FastmailAccount, "id" | "addedAt">) => Promise<void>;
  onRenameAccount: (accountId: string, label: string) => Promise<void>;
  onReorderAccounts: (fromIndex: number, toIndex: number) => Promise<void>;
  onRemoveAccount: (accountId: string) => Promise<void>;
  onBack: () => void;
}

export function AccountsView({
  accounts,
  settings,
  onUpdateSettings,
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
  const [inlinePermissionNote, setInlinePermissionNote] = useState<string | null>(null);
  const [inlineBusy, setInlineBusy] = useState(false);

  const onUpdateSettingsRef = useRef(onUpdateSettings);
  onUpdateSettingsRef.current = onUpdateSettings;

  useEffect(() => {
    let cancelled = false;

    async function loadShortcut() {
      if (typeof chrome === "undefined" || typeof chrome.commands?.getAll !== "function") {
        return;
      }
      try {
        const commands = await chrome.commands.getAll();
        if (cancelled) return;
        const executeAction = commands.find((cmd) => cmd.name === "_execute_action");
        setShortcut(executeAction?.shortcut?.trim() ?? "");
      } catch {
        // Ignore when chrome.commands is unavailable.
      }
    }

    void loadShortcut();
    const handleFocus = () => {
      void loadShortcut();
    };
    window.addEventListener("focus", handleFocus);
    return () => {
      cancelled = true;
      window.removeEventListener("focus", handleFocus);
    };
  }, []);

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

  function handleOpenShortcuts() {
    if (typeof chrome !== "undefined" && typeof chrome.tabs?.create === "function") {
      void chrome.tabs.create({ url: "chrome://extensions/shortcuts" });
    }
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

  useEffect(() => {
    if (confirmRemoveId === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key === "Escape") {
        event.preventDefault();
        event.stopPropagation();
        setConfirmRemoveId(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [confirmRemoveId]);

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

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-title">{t("settingShortcutTitle")}</div>
          <div className="setting-desc">{t("settingShortcutDesc")}</div>
        </div>
        <div className="shortcut-controls">
          {shortcut ? (
            <>
              <span className="shortcut-keys" aria-hidden="true">
                {parseShortcutKeys(shortcut).map((key, i) => (
                  <kbd key={`${key}-${i}`} className="shortcut-key">
                    {key}
                  </kbd>
                ))}
              </span>
              <button
                type="button"
                className="btn-ghost shortcut-edit-btn"
                aria-label={t("editShortcutAria", [shortcut])}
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
          <div className="setting-title">{t("settingSiteIconsTitle")}</div>
          <div className="setting-desc">{t("settingSiteIconsDesc")}</div>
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

  const privacyNote = (
    <details className="privacy-disclosure">
      <summary className="privacy-summary">{t("privacySecurityTitle")}</summary>
      <div className="privacy-disclosure-body">
        <p>{t("privacyTokenNote")}</p>
        <p>
          {renderLocalizedSlots("privacyOpenSource", [
            <a
              className="inline-link"
              href="https://github.com/davdroman/masquerade"
              target="_blank"
              rel="noreferrer"
            >
              GitHub
            </a>,
          ])}
        </p>
      </div>
    </details>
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

        <details className="card prefs-disclosure">
          <summary className="prefs-summary">{t("displayPrivacyPrefsSummary")}</summary>
          <div className="settings-card prefs-disclosure-body">{preferencesContent}</div>
        </details>

        {privacyNote}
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
                    className="btn-primary"
                    onClick={() => void saveRename(account.id)}
                  >
                    {t("save")}
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setEditingId(null)}
                  >
                    {t("cancel")}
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

      <div className="card">
        <h2 className="section-title" style={{ marginBottom: 8 }}>
          {t("addAnotherAccountHeading")}
        </h2>
        <AccountForm onAdded={onAddAccount} submitLabel={t("addAccountButton")} />
      </div>

      {privacyNote}
    </>
  );
}
