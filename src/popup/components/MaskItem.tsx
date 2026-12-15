import { useEffect, useState, type FormEvent } from "react";
import { resolveMaskDomain } from "../../lib/serviceDomains";
import type {
  MaskedEmailState,
  MaskedEmailWithAccount,
  UpdateMaskedEmailInput,
} from "../../lib/types";
import { SiteIcon } from "./SiteIcon";

interface MaskItemProps {
  mask: MaskedEmailWithAccount;
  showAccountBadge: boolean;
  remoteFaviconFallback: boolean;
  copiedEmail: string | null;
  onCopy: (email: string) => void;
  onUpdate: (
    accountId: string,
    maskId: string,
    patch: UpdateMaskedEmailInput,
  ) => Promise<void>;
  onDestroy: (accountId: string, maskId: string) => Promise<void>;
}

function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.toLocaleDateString(undefined, {
    month: "short",
    day: "numeric",
    year: date.getFullYear() === new Date().getFullYear() ? undefined : "numeric",
  });
}

export function MaskItem({
  mask,
  showAccountBadge,
  remoteFaviconFallback,
  copiedEmail,
  onCopy,
  onUpdate,
  onDestroy,
}: MaskItemProps) {
  const [editing, setEditing] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"delete" | "destroy" | null>(null);
  const [draftDomain, setDraftDomain] = useState(mask.forDomain);
  const [draftDescription, setDraftDescription] = useState(mask.description);
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  useEffect(() => {
    if (!editing && confirmMode === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      if (editing) {
        setEditing(false);
        setDraftDomain(mask.forDomain);
        setDraftDescription(mask.description);
      } else if (confirmMode !== null) {
        setConfirmMode(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown);
    return () => window.removeEventListener("keydown", handleKeyDown);
  }, [editing, confirmMode, mask.forDomain, mask.description]);

  const isCopied = copiedEmail === mask.email;
  const resolved = resolveMaskDomain(mask);
  const isMuted = mask.state === "disabled" || mask.state === "deleted";
  const canDestroy = mask.lastMessageAt === null;

  const trimmedDescription = mask.description.trim();
  const primaryTitle = trimmedDescription || resolved?.domain || mask.email;
  const showSubtitleDomain = Boolean(
    resolved?.domain && resolved.domain.toLowerCase() !== primaryTitle.toLowerCase(),
  );

  async function runAction(action: () => Promise<void>) {
    setError(null);
    setBusy(true);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusy(false);
    }
  }

  function handleToggleState() {
    const nextState: MaskedEmailState =
      mask.state === "enabled" || mask.state === "pending" ? "disabled" : "enabled";
    void runAction(() => onUpdate(mask.accountId, mask.id, { state: nextState }));
  }

  function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    void runAction(async () => {
      await onUpdate(mask.accountId, mask.id, {
        forDomain: draftDomain.trim(),
        description: draftDescription.trim(),
      });
      setEditing(false);
    });
  }

  return (
    <div className={`mask-card${isMuted ? " muted" : ""}`}>
      <div className="mask-header">
        <SiteIcon
          domain={resolved?.domain ?? null}
          fallbackLabel={primaryTitle}
          remoteFallbackEnabled={remoteFaviconFallback}
          inferred={resolved?.inferred}
          size="md"
        />

        <div className="mask-heading">
          <div className="mask-title-row">
            <span className="mask-title" title={primaryTitle}>
              {primaryTitle}
            </span>
            {showAccountBadge && <span className="badge account">{mask.accountLabel}</span>}
            {mask.state !== "enabled" && (
              <span className={`badge state-${mask.state}`}>{mask.state}</span>
            )}
          </div>

          {showSubtitleDomain && resolved && (
            <div className="mask-subtitle">
              <span
                className={`mask-domain${resolved.inferred ? " inferred" : ""}`}
                title={resolved.inferred ? "Domain inferred from description" : resolved.domain}
              >
                {resolved.domain}
              </span>
            </div>
          )}
        </div>

        <button
          type="button"
          className={`copy-chip${isCopied ? " copied" : ""}`}
          onClick={() => onCopy(mask.email)}
        >
          {isCopied ? "Copied" : "Copy"}
        </button>
      </div>

      <button
        type="button"
        className="mask-address-row"
        title="Click to copy masked email"
        onClick={() => onCopy(mask.email)}
      >
        <span className="mask-address">{mask.email}</span>
      </button>

      {editing && (
        <form className="form" onSubmit={handleSaveEdit}>
          <div className="field">
            <label htmlFor={`domain-${mask.id}`}>For Domain</label>
            <input
              id={`domain-${mask.id}`}
              className="input"
              value={draftDomain}
              onChange={(e) => setDraftDomain(e.target.value)}
              placeholder="https://example.com"
              disabled={busy}
            />
          </div>
          <div className="field">
            <label htmlFor={`desc-${mask.id}`}>Description</label>
            <input
              id={`desc-${mask.id}`}
              className="input"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder="What is this address for?"
              disabled={busy}
              autoFocus
            />
          </div>
          <div className="form-actions">
            <button
              type="button"
              className="btn-secondary"
              onClick={() => {
                setEditing(false);
                setDraftDomain(mask.forDomain);
                setDraftDescription(mask.description);
              }}
              disabled={busy}
            >
              Cancel
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busy ? "Saving…" : "Save"}
            </button>
          </div>
        </form>
      )}

      {confirmMode && (
        <div className="confirm-bar">
          <span>
            {confirmMode === "destroy"
              ? "Permanently remove this unused address?"
              : "Mark deleted? Incoming mail will bounce."}
          </span>
          <div className="mask-actions-right">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setConfirmMode(null)}
              disabled={busy}
            >
              Cancel
            </button>
            <button
              type="button"
              className="btn-danger"
              disabled={busy}
              onClick={() => {
                const mode = confirmMode;
                setConfirmMode(null);
                if (mode === "destroy") {
                  void runAction(() => onDestroy(mask.accountId, mask.id));
                } else {
                  void runAction(() =>
                    onUpdate(mask.accountId, mask.id, { state: "deleted" }),
                  );
                }
              }}
            >
              {modeLabel(confirmMode)}
            </button>
          </div>
        </div>
      )}

      {error && (
        <div className="field-error" role="alert">
          {error}
        </div>
      )}

      <div className="mask-actions">
        <span className="mask-date">
          {mask.lastMessageAt
            ? `Last mail ${formatDate(mask.lastMessageAt)}`
            : mask.createdAt
              ? `Created ${formatDate(mask.createdAt)}`
              : ""}
        </span>
        <div className="mask-actions-right">
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={() => {
              setEditing((v) => !v);
              setDraftDomain(mask.forDomain);
              setDraftDescription(mask.description);
              setConfirmMode(null);
            }}
          >
            Edit
          </button>
          <button
            type="button"
            className="btn-ghost"
            disabled={busy}
            onClick={handleToggleState}
          >
            {mask.state === "enabled" || mask.state === "pending" ? "Disable" : "Enable"}
          </button>
          {mask.state !== "deleted" ? (
            <button
              type="button"
              className="btn-ghost danger"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setConfirmMode(canDestroy ? "destroy" : "delete");
              }}
            >
              Delete
            </button>
          ) : canDestroy ? (
            <button
              type="button"
              className="btn-ghost danger"
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setConfirmMode("destroy");
              }}
            >
              Purge
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
}

function modeLabel(mode: "delete" | "destroy"): string {
  return mode === "destroy" ? "Delete Forever" : "Delete";
}
