import { memo, useEffect, useState, type FormEvent } from "react";
import { resolveMaskDomain, type ResolvedDomain } from "../../lib/serviceDomains";
import type {
  MaskedEmailState,
  MaskedEmailWithAccount,
  UpdateMaskedEmailInput,
} from "../../lib/types";
import { CheckIcon, CopyIcon } from "./Icons";
import { SiteIcon } from "./SiteIcon";

type BusyAction = "toggle" | "delete" | "destroy" | "edit" | null;

interface MaskItemProps {
  mask: MaskedEmailWithAccount;
  resolvedDomain?: ResolvedDomain | null;
  highlighted?: boolean;
  showAccountBadge: boolean;
  remoteFaviconFallback: boolean;
  isCopied: boolean;
  onCopy: (email: string) => void;
  onUpdate: (
    accountId: string,
    maskId: string,
    patch: UpdateMaskedEmailInput,
  ) => Promise<void>;
  onDestroy: (accountId: string, maskId: string) => Promise<void>;
}

const SAME_YEAR_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
});

const OTHER_YEAR_DATE_FORMATTER = new Intl.DateTimeFormat(undefined, {
  month: "short",
  day: "numeric",
  year: "numeric",
});

function formatDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return date.getFullYear() === new Date().getFullYear()
    ? SAME_YEAR_DATE_FORMATTER.format(date)
    : OTHER_YEAR_DATE_FORMATTER.format(date);
}

export const MaskItem = memo(function MaskItem({
  mask,
  resolvedDomain,
  highlighted = false,
  showAccountBadge,
  remoteFaviconFallback,
  isCopied,
  onCopy,
  onUpdate,
  onDestroy,
}: MaskItemProps) {
  const [editing, setEditing] = useState(false);
  const [confirmMode, setConfirmMode] = useState<"delete" | "destroy" | null>(null);
  const [draftDomain, setDraftDomain] = useState(mask.forDomain);
  const [draftDescription, setDraftDescription] = useState(mask.description);
  const [busyAction, setBusyAction] = useState<BusyAction>(null);
  const [error, setError] = useState<string | null>(null);

  const busy = busyAction !== null;

  useEffect(() => {
    if (!editing && confirmMode === null) return;
    function handleKeyDown(event: KeyboardEvent) {
      if (event.key !== "Escape") return;
      event.preventDefault();
      event.stopPropagation();
      if (editing) {
        setEditing(false);
        setDraftDomain(mask.forDomain);
        setDraftDescription(mask.description);
      } else if (confirmMode !== null) {
        setConfirmMode(null);
      }
    }
    window.addEventListener("keydown", handleKeyDown, true);
    return () => window.removeEventListener("keydown", handleKeyDown, true);
  }, [editing, confirmMode, mask.forDomain, mask.description]);

  const resolved = resolvedDomain !== undefined ? resolvedDomain : resolveMaskDomain(mask);
  const isMuted = mask.state === "disabled" || mask.state === "deleted";
  const isEnabledOrPending = mask.state === "enabled" || mask.state === "pending";
  const canDestroy = mask.lastMessageAt === null;

  const trimmedDescription = mask.description.trim();
  const primaryTitle = trimmedDescription || resolved?.domain || mask.email;
  const showSubtitleDomain = Boolean(
    resolved?.domain && resolved.domain.toLowerCase() !== primaryTitle.toLowerCase(),
  );

  async function runAction(kind: NonNullable<BusyAction>, action: () => Promise<void>) {
    setError(null);
    setBusyAction(kind);
    try {
      await action();
    } catch (err) {
      setError(err instanceof Error ? err.message : "Action failed.");
    } finally {
      setBusyAction(null);
    }
  }

  function handleToggleState() {
    const nextState: MaskedEmailState = isEnabledOrPending ? "disabled" : "enabled";
    void runAction("toggle", () => onUpdate(mask.accountId, mask.id, { state: nextState }));
  }

  function handleSaveEdit(event: FormEvent) {
    event.preventDefault();
    void runAction("edit", async () => {
      await onUpdate(mask.accountId, mask.id, {
        forDomain: draftDomain.trim(),
        description: draftDescription.trim(),
      });
      setEditing(false);
    });
  }

  return (
    <div
      className={`mask-card${highlighted ? " highlighted" : ""}${isMuted ? " muted" : ""}`}
    >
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
            {(mask.state === "disabled" || mask.state === "deleted") && (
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
      </div>

      <button
        type="button"
        className={`mask-address-row${isCopied ? " copied" : ""}`}
        title={isCopied ? "Copied to clipboard" : "Click to copy masked email"}
        aria-label={isCopied ? `Copied ${mask.email}` : `Copy ${mask.email}`}
        onClick={() => onCopy(mask.email)}
      >
        <span className="mask-address">{mask.email}</span>
        <span className="mask-copy-indicator" aria-hidden="true">
          {isCopied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          <span>{isCopied ? "Copied" : "Copy"}</span>
        </span>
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
              {busyAction === "edit" ? "Saving…" : "Save"}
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
                  void runAction("destroy", () => onDestroy(mask.accountId, mask.id));
                } else {
                  void runAction("delete", () =>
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
            {busyAction === "toggle"
              ? isEnabledOrPending
                ? "Disabling…"
                : "Enabling…"
              : isEnabledOrPending
                ? "Disable"
                : "Enable"}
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
              {busyAction === "delete"
                ? "Deleting…"
                : busyAction === "destroy"
                  ? "Purging…"
                  : "Delete"}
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
              {busyAction === "destroy" ? "Purging…" : "Purge"}
            </button>
          ) : null}
        </div>
      </div>
    </div>
  );
});

function modeLabel(mode: "delete" | "destroy"): string {
  return mode === "destroy" ? "Delete Forever" : "Delete";
}
