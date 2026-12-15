import { useState, type FormEvent } from "react";
import { validateEmailPrefix } from "../../lib/domain";
import { t } from "../../lib/i18n";
import {
  derivePrefixFromDescription,
  suggestDescriptionForDomain,
} from "../../lib/serviceDomains";
import type { CreateMaskedEmailInput, FastmailAccount } from "../../lib/types";
import { renderLocalizedSlots } from "./LocalizedMessage";

interface CreateMaskFormProps {
  accounts: FastmailAccount[];
  defaultAccountId: string;
  defaultForDomain: string;
  defaultDescription?: string;
  autoPrefixAddresses?: boolean;
  onCreate: (accountId: string, input: CreateMaskedEmailInput) => Promise<void>;
  onCancel: () => void;
}

export function getAccountMaskDomain(account: FastmailAccount): string {
  if (account.defaultMaskDomain) return account.defaultMaskDomain;
  const atIndex = account.username.indexOf("@");
  if (atIndex >= 0 && atIndex < account.username.length - 1) {
    return account.username.slice(atIndex + 1);
  }
  return account.label;
}

export function formatAccountOptionLabel(account: FastmailAccount): string {
  const domain = getAccountMaskDomain(account);
  if (account.label.toLowerCase().includes(domain.toLowerCase())) {
    return `${account.label} (@${domain})`;
  }
  return `${account.label} · @${domain}`;
}

export function CreateMaskForm({
  accounts,
  defaultAccountId,
  defaultForDomain,
  defaultDescription = "",
  autoPrefixAddresses = false,
  onCreate,
  onCancel,
}: CreateMaskFormProps) {
  const [accountId, setAccountId] = useState(defaultAccountId);
  const [forDomain, setForDomain] = useState(defaultForDomain);
  const [description, setDescription] = useState(defaultDescription);
  const [descriptionTouched, setDescriptionTouched] = useState(false);
  const [emailPrefix, setEmailPrefix] = useState(() =>
    autoPrefixAddresses ? derivePrefixFromDescription(defaultDescription) : "",
  );
  const [prefixTouched, setPrefixTouched] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const prefixError = validateEmailPrefix(emailPrefix);
  const selectedAccount = accounts.find((a) => a.id === accountId) ?? accounts[0];
  const selectedMaskDomain = selectedAccount ? getAccountMaskDomain(selectedAccount) : "";
  const prefixFeedbackId = "fme-create-prefix-feedback";
  const hasPrefixFeedback = Boolean(prefixError || (emailPrefix.trim() && selectedMaskDomain));

  function handleForDomainChange(nextDomain: string) {
    setForDomain(nextDomain);
    if (!descriptionTouched) {
      const suggested = suggestDescriptionForDomain(nextDomain);
      setDescription(suggested);
      if (autoPrefixAddresses && !prefixTouched) {
        setEmailPrefix(derivePrefixFromDescription(suggested));
      }
    }
  }

  function handleDescriptionChange(nextDescription: string) {
    setDescriptionTouched(true);
    setDescription(nextDescription);
    if (autoPrefixAddresses && !prefixTouched) {
      setEmailPrefix(derivePrefixFromDescription(nextDescription));
    }
  }

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    if (prefixError) return;

    setError(null);
    setSubmitting(true);
    try {
      await onCreate(accountId, {
        forDomain: forDomain.trim(),
        description: description.trim(),
        emailPrefix: emailPrefix.trim() || undefined,
        state: "enabled",
      });
    } catch (err) {
      setError(err instanceof Error ? err.message : t("errorCreateMaskedEmailFailed"));
      setSubmitting(false);
    }
  }

  return (
    <div className="card">
      <div className="section-header" style={{ marginBottom: 8 }}>
        <h2 className="section-title">
          {t("newMaskedEmailTitle")}
          {selectedMaskDomain ? ` · @${selectedMaskDomain}` : ""}
        </h2>
      </div>

      <form className="form" onSubmit={handleSubmit}>
        {accounts.length > 1 && (
          <div className="field">
            <label htmlFor="fme-create-account">{t("fieldAccountAndDomain")}</label>
            <select
              id="fme-create-account"
              className="input"
              value={accountId}
              onChange={(e) => setAccountId(e.target.value)}
              disabled={submitting}
            >
              {accounts.map((acc) => (
                <option key={acc.id} value={acc.id}>
                  {formatAccountOptionLabel(acc)}
                </option>
              ))}
            </select>
          </div>
        )}

        <div className="field">
          <label htmlFor="fme-create-domain">{t("fieldForDomainOptional")}</label>
          <input
            id="fme-create-domain"
            className="input"
            type="text"
            placeholder="https://example.com"
            value={forDomain}
            onChange={(e) => handleForDomainChange(e.target.value)}
            disabled={submitting}
          />
        </div>

        <div className="field">
          <label htmlFor="fme-create-desc">{t("fieldDescriptionOptional")}</label>
          <input
            id="fme-create-desc"
            className="input"
            type="text"
            placeholder={t("placeholderDescription")}
            value={description}
            onChange={(e) => handleDescriptionChange(e.target.value)}
            disabled={submitting}
            autoFocus
          />
        </div>

        <div className="field">
          <label htmlFor="fme-create-prefix">{t("fieldCustomPrefixOptional")}</label>
          <input
            id="fme-create-prefix"
            className="input"
            type="text"
            placeholder={t("placeholderCustomPrefix")}
            value={emailPrefix}
            onChange={(e) => {
              setPrefixTouched(true);
              setEmailPrefix(e.target.value.toLowerCase());
            }}
            disabled={submitting}
            spellCheck={false}
            aria-invalid={Boolean(prefixError)}
            aria-describedby={hasPrefixFeedback ? prefixFeedbackId : undefined}
          />
          {prefixError ? (
            <span id={prefixFeedbackId} className="field-error" role="alert">
              {prefixError}
            </span>
          ) : (
            emailPrefix.trim() &&
            selectedMaskDomain && (
              <span id={prefixFeedbackId} className="field-hint">
                {renderLocalizedSlots("prefixPreview", [
                  <code>
                    {emailPrefix.trim()}.1234@{selectedMaskDomain}
                  </code>,
                ])}
              </span>
            )
          )}
        </div>

        {error && (
          <div className="banner error" role="alert">
            {error}
          </div>
        )}

        <div className="form-actions">
          <button type="button" className="btn-secondary" onClick={onCancel} disabled={submitting}>
            {t("cancel")}
          </button>
          <button type="submit" className="btn-primary" disabled={submitting || Boolean(prefixError)}>
            {submitting ? t("creating") : t("createAndCopy")}
          </button>
        </div>
      </form>
    </div>
  );
}
