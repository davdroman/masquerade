import { useEffect, useRef, useState } from "react";
import {
  hasInlineHostPermission,
  injectInlineHelperIntoActiveTab,
  removeInlineHostPermission,
  requestInlineHostPermission,
  syncInlineContentScript,
} from "../../lib/inlineHelper";
import type { DisplayMode, ExtensionSettings, FastmailAccount } from "../../lib/types";
import { AccountForm } from "./AccountForm";
import { ArrowDownIcon, ArrowUpIcon, DragGripIcon } from "./Icons";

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

const MAC_MODIFIER_GLYPHS = new Set(["⌘", "⇧", "⌥", "⌃", "⌫", "⏎", "⇥", "⎋", "↑", "↓", "←", "→"]);

function parseShortcutKeys(shortcut: string): string[] {
  const trimmed = shortcut.trim();
  if (!trimmed) return [];
  if (trimmed.includes("+")) {
    return trimmed
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  const tokens: string[] = [];
  let rest = "";
  for (const ch of Array.from(trimmed)) {
    if (MAC_MODIFIER_GLYPHS.has(ch)) {
      if (rest) {
        tokens.push(rest);
        rest = "";
      }
      tokens.push(ch);
    } else if (ch.trim()) {
      rest += ch;
    }
  }
  if (rest) {
    tokens.push(rest);
  }
  return tokens;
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
          setInlinePermissionNote("Site access was not granted.");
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
        setConfirmRemoveId(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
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
          <div className="setting-title">Appearance</div>
          <div className="setting-desc">Matches your system theme, or pin Light or Dark.</div>
        </div>
        <div className="segmented" role="group" aria-label="Appearance theme">
          {(
            [
              ["system", "Auto"],
              ["light", "Light"],
              ["dark", "Dark"],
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
          <div className="setting-title">Display Style</div>
          <div className="setting-desc">Open as a docked side panel or floating popup.</div>
        </div>
        <div className="segmented" role="group" aria-label="Extension display style">
          <button
            type="button"
            aria-pressed={settings.displayMode === "sidepanel"}
            className={`segmented-btn${settings.displayMode === "sidepanel" ? " active" : ""}`}
            onClick={() => void onSwitchDisplayMode("sidepanel")}
          >
            Side panel
          </button>
          <button
            type="button"
            aria-pressed={settings.displayMode === "popup"}
            className={`segmented-btn${settings.displayMode === "popup" ? " active" : ""}`}
            onClick={() => void onSwitchDisplayMode("popup")}
          >
            Floating
          </button>
        </div>
      </div>

      <div className="setting-divider" />

      <div className="setting-row">
        <div className="setting-info">
          <div className="setting-title">Keyboard Shortcut</div>
          <div className="setting-desc">Assign a shortcut to open and close the extension.</div>
        </div>
        <div className="shortcut-controls">
          {shortcut ? (
            <>
              <button
                type="button"
                className="shortcut-keys-btn"
                title="Change keyboard shortcut"
                aria-label={`Keyboard shortcut ${shortcut}. Click to change`}
                onClick={handleOpenShortcuts}
              >
                {parseShortcutKeys(shortcut).map((key, i) => (
                  <kbd key={`${key}-${i}`} className="shortcut-key">
                    {key}
                  </kbd>
                ))}
              </button>
              <button
                type="button"
                className="btn-ghost shortcut-edit-btn"
                onClick={handleOpenShortcuts}
              >
                Edit
              </button>
            </>
          ) : (
            <button
              type="button"
              className="btn-secondary shortcut-btn"
              onClick={handleOpenShortcuts}
            >
              Set shortcut
            </button>
          )}
        </div>
      </div>

      <div className="setting-divider" />

      <div className="setting-group">
        <label className="setting-row toggle-row">
          <div className="setting-info">
            <div className="setting-title">Email Field Helper</div>
            <div className="setting-desc">
              Show a prompt below email fields on webpages to create or fill a masked email. Asks
              for site access when turned on.
            </div>
            {inlinePermissionNote && (
              <div className="setting-status-note" role="status">
                {inlinePermissionNote}
              </div>
            )}
          </div>
          <input
            type="checkbox"
            className="toggle-checkbox"
            checked={settings.inlineEmailHelper}
            disabled={inlineBusy}
            onChange={(e) => void handleToggleInlineHelper(e.target.checked)}
          />
        </label>

        {settings.inlineEmailHelper && (
          <label className="setting-row toggle-row setting-subrow">
            <div className="setting-info">
              <div className="setting-title">Include Existing Addresses</div>
              <div className="setting-desc">
                Also show masked emails you already have for that website so you can fill them in
                one click.
              </div>
            </div>
            <input
              type="checkbox"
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
          <div className="setting-title">Site Icons via DuckDuckGo</div>
          <div className="setting-desc">
            Look up real website logos for sites you haven&apos;t visited yet instead of showing
            letter badges. Turning this on sends the website domains in your list to DuckDuckGo.
          </div>
        </div>
        <input
          type="checkbox"
          className="toggle-checkbox"
          checked={settings.remoteFaviconFallback}
          onChange={(e) => void onUpdateSettings({ remoteFaviconFallback: e.target.checked })}
        />
      </label>
    </>
  );

  const privacyNote = (
    <details className="privacy-disclosure">
      <summary className="privacy-summary">Privacy &amp; security</summary>
      <div className="privacy-disclosure-body">
        <p>
          Your API token stays on this device — it is never synced to the cloud or sent anywhere
          except Fastmail&apos;s official servers. With only the Masked Email permission, this
          extension cannot read or send your mail.
        </p>
        <p>
          This extension is open source, so you can inspect every line of code on{" "}
          <a
            href="https://github.com/davdroman/fastmail-masked-email"
            target="_blank"
            rel="noreferrer"
          >
            GitHub
          </a>
          .
        </p>
      </div>
    </details>
  );

  if (accounts.length === 0) {
    return (
      <>
        <div className="card">
          <h2 className="section-title" style={{ marginBottom: 8 }}>
            Connect Your Fastmail Account
          </h2>
          <AccountForm onAdded={onAddAccount} submitLabel="Connect Fastmail" />
        </div>

        <details className="card prefs-disclosure">
          <summary className="prefs-summary">Display &amp; privacy preferences</summary>
          <div className="settings-card prefs-disclosure-body">{preferencesContent}</div>
        </details>

        {privacyNote}
      </>
    );
  }

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">Settings &amp; Accounts</h2>
        <button type="button" className="btn-secondary" onClick={onBack}>
          Done
        </button>
      </div>

      <div className="card settings-card">{preferencesContent}</div>

      <div className="section-header">
        <h2 className="section-title">Fastmail Accounts ({accounts.length})</h2>
        {accounts.length > 1 && <span className="field-hint">Drag or use arrows to reorder</span>}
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
                    value={draftLabel}
                    onChange={(e) => setDraftLabel(e.target.value)}
                    onKeyDown={(e) => {
                      if (e.key === "Enter") void saveRename(account.id);
                      if (e.key === "Escape") {
                        e.preventDefault();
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
                    Save
                  </button>
                  <button
                    type="button"
                    className="btn-secondary"
                    onClick={() => setEditingId(null)}
                  >
                    Cancel
                  </button>
                </div>
              ) : (
                <div className="account-row-top">
                  <div className="account-identity">
                    {accounts.length > 1 && (
                      <span className="drag-handle" title="Drag to reorder" aria-hidden="true">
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
                          title="Move up"
                          aria-label={`Move ${account.label} up`}
                          disabled={index === 0}
                          onClick={() => void onReorderAccounts(index, index - 1)}
                        >
                          <ArrowUpIcon size={14} />
                        </button>
                        <button
                          type="button"
                          className="btn-ghost"
                          title="Move down"
                          aria-label={`Move ${account.label} down`}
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
                      Rename
                    </button>
                    <button
                      type="button"
                      className="btn-ghost danger"
                      onClick={() => setConfirmRemoveId(account.id)}
                    >
                      Remove
                    </button>
                  </div>
                </div>
              )}

              {isConfirming && (
                <div className="confirm-bar">
                  <span>Remove this account from the extension?</span>
                  <div className="mask-actions-right">
                    <button
                      type="button"
                      className="btn-ghost"
                      onClick={() => setConfirmRemoveId(null)}
                    >
                      Cancel
                    </button>
                    <button
                      type="button"
                      className="btn-danger"
                      onClick={() => {
                        setConfirmRemoveId(null);
                        void onRemoveAccount(account.id);
                      }}
                    >
                      Remove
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
          Add Another Account
        </h2>
        <AccountForm onAdded={onAddAccount} submitLabel="Add Account" />
      </div>

      {privacyNote}
    </>
  );
}
