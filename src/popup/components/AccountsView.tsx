import { useEffect, useState } from "react";
import type { DisplayMode, ExtensionSettings, FastmailAccount } from "../../lib/types";
import { AccountForm } from "./AccountForm";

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

  return (
    <>
      <div className="section-header">
        <h2 className="section-title">Settings &amp; Accounts</h2>
        {accounts.length > 0 && (
          <button type="button" className="btn-secondary" onClick={onBack}>
            Done
          </button>
        )}
      </div>

      <div className="card settings-card">
        <div className="setting-row">
          <div className="setting-info">
            <div className="setting-title">Appearance</div>
            <div className="setting-desc">
              Follows your system appearance by default, or pin Light or Dark to match Fastmail.
            </div>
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
            <div className="setting-desc">
              Choose whether clicking the toolbar icon opens a docked side panel or a floating
              popup.
            </div>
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

        <label className="setting-row toggle-row">
          <div className="setting-info">
            <div className="setting-title">DuckDuckGo Favicon Fallback</div>
            <div className="setting-desc">
              By default, site icons are read strictly from your browser&apos;s local cache (zero
              external requests). Turn on to fetch uncached icons from{" "}
              <code>icons.duckduckgo.com</code>, which shares displayed domains with DuckDuckGo.
            </div>
          </div>
          <input
            type="checkbox"
            className="toggle-checkbox"
            checked={settings.remoteFaviconFallback}
            onChange={(e) =>
              void onUpdateSettings({ remoteFaviconFallback: e.target.checked })
            }
          />
        </label>
      </div>

      {accounts.length > 0 && (
        <>
          <div className="section-header">
            <h2 className="section-title">Fastmail Accounts ({accounts.length})</h2>
            {accounts.length > 1 && (
              <span className="field-hint">Drag or use arrows to reorder</span>
            )}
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
                            ⋮⋮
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
                              ↑
                            </button>
                            <button
                              type="button"
                              className="btn-ghost"
                              title="Move down"
                              aria-label={`Move ${account.label} down`}
                              disabled={index === accounts.length - 1}
                              onClick={() => void onReorderAccounts(index, index + 1)}
                            >
                              ↓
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
        </>
      )}

      <div className="card">
        <h2 className="section-title" style={{ marginBottom: 8 }}>
          {accounts.length === 0 ? "Connect Your Fastmail Account" : "Add Another Account"}
        </h2>
        <AccountForm
          onAdded={onAddAccount}
          submitLabel={accounts.length === 0 ? "Connect Fastmail" : "Add Account"}
        />
      </div>

      <div className="privacy-note">
        <strong>Device-only storage:</strong> API tokens are stored exclusively in{" "}
        <code>chrome.storage.local</code> on this machine and only ever sent to{" "}
        <code>api.fastmail.com</code> / <code>jmap.fastmail.com</code>.
      </div>
    </>
  );
}
