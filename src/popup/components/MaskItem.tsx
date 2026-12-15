import { memo, useEffect, useState, type FormEvent } from "react";
import { formatRelativeLastMessage } from "../../lib/dateFormat";
import { t } from "../../lib/i18n";
import { resolveMaskDomain, type ResolvedDomain } from "../../lib/serviceDomains";
import type {
  MaskedEmailState,
  MaskedEmailWithAccount,
  UpdateMaskedEmailInput,
} from "../../lib/types";
import {
  CheckIcon,
  CopyIcon,
  EditIcon,
  RestoreIcon,
  TrashIcon,
} from "./Icons";
import { SiteIcon } from "./SiteIcon";

type BusyAction = "disable" | "enable" | "restore" | "delete" | "destroy" | "edit" | null;

interface MaskItemProps {
  mask: MaskedEmailWithAccount;
  resolvedDomain?: ResolvedDomain | null;
  highlighted?: boolean;
  lingerState?: "lingering" | "exiting";
  entering?: boolean;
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

function formatExactDate(iso: string): string {
  if (!iso) return "";
  const date = new Date(iso);
  if (Number.isNaN(date.getTime())) return "";
  return OTHER_YEAR_DATE_FORMATTER.format(date);
}

export const MaskItem = memo(function MaskItem({
  mask,
  resolvedDomain,
  highlighted = false,
  lingerState,
  entering = false,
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
  const canDelete = mask.state !== "deleted";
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
      setError(err instanceof Error ? err.message : t("errorActionFailed"));
    } finally {
      setBusyAction(null);
    }
  }

  function handleToggleState() {
    const nextState: MaskedEmailState = isEnabledOrPending ? "disabled" : "enabled";
    const actionKind: NonNullable<BusyAction> = isEnabledOrPending
      ? "disable"
      : mask.state === "deleted"
        ? "restore"
        : "enable";
    void runAction(actionKind, () => onUpdate(mask.accountId, mask.id, { state: nextState }));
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

  const lastMessageRelative = mask.lastMessageAt
    ? formatRelativeLastMessage(mask.lastMessageAt)
    : "";
  const dateLabel = lastMessageRelative || t("noMessagesReceived");
  const formattedCreatedDate = mask.createdAt ? formatDate(mask.createdAt) : "";
  const dateTooltip = lastMessageRelative
    ? formatExactDate(mask.lastMessageAt!)
    : formattedCreatedDate
      ? t("createdDate", [formattedCreatedDate])
      : undefined;

  const isLingering = lingerState === "lingering";
  const isExiting = lingerState === "exiting";
  const slotClassName = `mask-item-slot${entering ? " entering" : ""}${isLingering ? " lingering" : ""}${isExiting ? " exiting" : ""}`;

  return (
    <div className={slotClassName}>
      <div className="mask-item-slot-inner">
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
                {mask.state === "disabled" && (
                  <span className="badge state-disabled">{t("stateDisabled")}</span>
                )}
              </div>

              {showSubtitleDomain && resolved && (
                <div className="mask-subtitle">
                  <span
                    className={`mask-domain${resolved.inferred ? " inferred" : ""}`}
                    title={resolved.inferred ? t("domainInferredTooltip") : resolved.domain}
                  >
                    {resolved.domain}
                  </span>
                </div>
              )}
            </div>

            {mask.state === "deleted" ? (
              <span className="badge state-deleted">{t("stateDeleted")}</span>
            ) : (
              <button
                type="button"
                role="switch"
                aria-checked={isEnabledOrPending}
                title={isEnabledOrPending ? t("disable") : t("enable")}
                aria-label={
                  isEnabledOrPending
                    ? t("disableItemAria", [primaryTitle])
                    : t("enableItemAria", [primaryTitle])
                }
                aria-busy={busyAction === "disable" || busyAction === "enable"}
                disabled={busy}
                className={`mask-switch${isEnabledOrPending ? " checked" : ""}`}
                onClick={handleToggleState}
              >
                <span className="mask-switch-thumb" aria-hidden="true" />
              </button>
            )}
          </div>

      <button
        type="button"
        className={`mask-address-row${isCopied ? " copied" : ""}`}
        title={isCopied ? t("copiedToClipboard") : t("clickToCopyMaskedEmail")}
        aria-label={
          isCopied
            ? t("copiedAddressAnnouncement", [mask.email])
            : t("copyAddressAria", [mask.email])
        }
        onClick={() => onCopy(mask.email)}
      >
        <span className="mask-address">{mask.email}</span>
        <span className="mask-copy-indicator" aria-hidden="true">
          {isCopied ? <CheckIcon size={13} /> : <CopyIcon size={13} />}
          <span>{isCopied ? t("copied") : t("copy")}</span>
        </span>
      </button>

      {editing && (
        <form className="form" onSubmit={handleSaveEdit}>
          <div className="field">
            <label htmlFor={`domain-${mask.id}`}>{t("fieldForDomain")}</label>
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
            <label htmlFor={`desc-${mask.id}`}>{t("fieldDescription")}</label>
            <input
              id={`desc-${mask.id}`}
              className="input"
              value={draftDescription}
              onChange={(e) => setDraftDescription(e.target.value)}
              placeholder={t("placeholderEditDescription")}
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
              {t("cancel")}
            </button>
            <button type="submit" className="btn-primary" disabled={busy}>
              {busyAction === "edit" ? t("saving") : t("save")}
            </button>
          </div>
        </form>
      )}

      {confirmMode && (
        <div className="confirm-bar">
          <span>
            {confirmMode === "destroy"
              ? t("confirmDestroyMask")
              : t("confirmDeleteMask")}
          </span>
          <div className="mask-actions-right">
            <button
              type="button"
              className="btn-ghost"
              onClick={() => setConfirmMode(null)}
              disabled={busy}
            >
              {t("cancel")}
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
        <span className="mask-date" title={dateTooltip || undefined}>
          {dateLabel}
        </span>
        <div className="mask-actions-right">
          {!editing && (
            <button
              type="button"
              className="btn-icon-action"
              title={t("edit")}
              aria-label={t("editItemAria", [primaryTitle])}
              disabled={busy}
              onClick={() => {
                setEditing(true);
                setDraftDomain(mask.forDomain);
                setDraftDescription(mask.description);
                setConfirmMode(null);
              }}
            >
              <EditIcon size={14} />
            </button>
          )}
          {mask.state === "deleted" && (
            <button
              type="button"
              className="btn-icon-action"
              title={t("restore")}
              aria-label={t("restoreItemAria", [primaryTitle])}
              aria-busy={busyAction === "restore"}
              disabled={busy}
              onClick={handleToggleState}
            >
              <RestoreIcon size={14} />
            </button>
          )}
          {(canDelete || canDestroy) && (
            <button
              type="button"
              className="btn-icon-action danger"
              title={mask.state === "deleted" ? t("deletePermanently") : t("delete")}
              aria-label={
                mask.state === "deleted"
                  ? t("deleteItemPermanentlyAria", [primaryTitle])
                  : t("deleteItemAria", [primaryTitle])
              }
              aria-busy={busyAction === "delete" || busyAction === "destroy"}
              disabled={busy}
              onClick={() => {
                setEditing(false);
                setConfirmMode(canDestroy ? "destroy" : "delete");
              }}
            >
              <TrashIcon size={14} />
            </button>
          )}
        </div>
      </div>
        </div>
      </div>
    </div>
  );
});

function modeLabel(mode: "delete" | "destroy"): string {
  return mode === "destroy" ? t("deleteForever") : t("delete");
}
