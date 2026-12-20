import { useRef, useState, type FormEvent } from "react";
import { getSyncBrandName } from "../../lib/browser";
import { fetchFastmailSession } from "../../lib/fastmail";
import { t } from "../../lib/i18n";
import type { FastmailAccount } from "../../lib/types";
import { renderLocalizedSlots } from "./LocalizedMessage";

interface AccountFormProps {
  onAdded: (account: Omit<FastmailAccount, "id" | "addedAt">) => Promise<void>;
  onCancel?: () => void;
  submitLabel?: string;
}

export function AccountForm({ onAdded, onCancel, submitLabel }: AccountFormProps) {
  const effectiveSubmitLabel = submitLabel ?? t("connectAccountButton");
  const [label, setLabel] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const tokenInputRef = useRef<HTMLInputElement>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const token = apiToken.trim();
    if (!token) {
      setError(t("errorEnterApiToken"));
      tokenInputRef.current?.focus();
      return;
    }

    setSubmitting(true);
    try {
      const session = await fetchFastmailSession(token);
      await onAdded({
        label: label.trim() || session.accountName || session.username,
        username: session.username,
        apiToken: token,
        jmapAccountId: session.jmapAccountId,
        apiUrl: session.apiUrl,
      });
      setLabel("");
      setApiToken("");
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errorConnectFastmail"));
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="fme-account-label">{t("fieldAccountLabelOptional")}</label>
        <input
          id="fme-account-label"
          className="input"
          type="text"
          placeholder={t("placeholderAccountLabel")}
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          disabled={submitting}
        />
      </div>

      <div className="field">
        <label htmlFor="fme-api-token">{t("fieldApiToken")}</label>
        <div className="input-row">
          <input
            ref={tokenInputRef}
            id="fme-api-token"
            className="input"
            type={showToken ? "text" : "password"}
            placeholder="fmu1-..."
            value={apiToken}
            onChange={(e) => setApiToken(e.target.value)}
            disabled={submitting}
            autoComplete="off"
            spellCheck={false}
          />
          <button
            type="button"
            className="btn-secondary"
            aria-pressed={showToken}
            aria-label={showToken ? t("hideApiTokenAria") : t("showApiTokenAria")}
            onClick={() => setShowToken((v) => !v)}
            disabled={submitting}
          >
            {showToken ? t("hide") : t("show")}
          </button>
        </div>
        <span className="field-hint">
          {renderLocalizedSlots("accountTokenInstructions", [
            <a
              className="inline-link"
              href="https://app.fastmail.com/settings/security/tokens"
              target="_blank"
              rel="noreferrer noopener"
            >
              {t("accountTokenSettingsLink")}
            </a>,
            <strong>{t("accountTokenProtocolJmap")}</strong>,
            <strong>{t("accountTokenReadOnlyAccess")}</strong>,
            <strong>{t("accountTokenMaskedEmailScope")}</strong>,
          ])}
        </span>
      </div>

      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}

      <div className="form-actions">
        {onCancel && (
          <button
            type="button"
            className="btn-secondary"
            onClick={onCancel}
            disabled={submitting}
          >
            {t("cancel")}
          </button>
        )}
        <button type="submit" className="btn-primary" disabled={submitting}>
          {submitting ? t("verifying") : effectiveSubmitLabel}
        </button>
      </div>

      <div className="account-privacy-note">
        <div className="account-privacy-title">{t("privacySecurityTitle")}</div>
        <p>{t("privacyTokenNote", [getSyncBrandName()])}</p>
        <p>
          {renderLocalizedSlots("privacyOpenSource", [
            <a
              className="inline-link"
              href="https://github.com/davdroman/masquerade"
              target="_blank"
              rel="noreferrer noopener"
            >
              GitHub
            </a>,
          ])}
        </p>
      </div>
    </form>
  );
}
