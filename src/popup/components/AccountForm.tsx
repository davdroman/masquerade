import { useState, type FormEvent } from "react";
import { fetchFastmailSession } from "../../lib/fastmail";
import type { FastmailAccount } from "../../lib/types";

interface AccountFormProps {
  onAdded: (account: Omit<FastmailAccount, "id" | "addedAt">) => Promise<void>;
  submitLabel?: string;
}

export function AccountForm({ onAdded, submitLabel = "Connect Account" }: AccountFormProps) {
  const [label, setLabel] = useState("");
  const [apiToken, setApiToken] = useState("");
  const [showToken, setShowToken] = useState(false);
  const [submitting, setSubmitting] = useState(false);
  const [error, setError] = useState<string | null>(null);

  async function handleSubmit(event: FormEvent) {
    event.preventDefault();
    setError(null);

    const token = apiToken.trim();
    if (!token) {
      setError("Enter a Fastmail API token.");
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
      setError(err instanceof Error ? err.message : "Could not connect to Fastmail.");
    } finally {
      setSubmitting(false);
    }
  }

  return (
    <form className="form" onSubmit={handleSubmit}>
      <div className="field">
        <label htmlFor="fme-account-label">Account Label (optional)</label>
        <input
          id="fme-account-label"
          className="input"
          type="text"
          placeholder="e.g. Personal or Work"
          value={label}
          onChange={(e) => setLabel(e.target.value)}
          disabled={submitting}
        />
      </div>

      <div className="field">
        <label htmlFor="fme-api-token">Fastmail API Token</label>
        <div className="input-row">
          <input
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
            aria-label={showToken ? "Hide API token" : "Show API token"}
            onClick={() => setShowToken((v) => !v)}
            disabled={submitting}
          >
            {showToken ? "Hide" : "Show"}
          </button>
        </div>
        <span className="field-hint">
          In{" "}
          <a
            className="inline-link"
            href="https://app.fastmail.com/settings/security/tokens"
            target="_blank"
            rel="noreferrer noopener"
          >
            Fastmail Settings → Privacy &amp; Security → API tokens
          </a>
          , create a token with <strong>Protocol: JMAP</strong>, <strong>Read-only access</strong>{" "}
          off, and only the <strong>Masked Email</strong> scope checked.
        </span>
      </div>

      {error && (
        <div className="banner error" role="alert">
          {error}
        </div>
      )}

      <div className="form-actions">
        <button type="submit" className="btn-primary" disabled={submitting || !apiToken.trim()}>
          {submitting ? "Verifying…" : submitLabel}
        </button>
      </div>
    </form>
  );
}
