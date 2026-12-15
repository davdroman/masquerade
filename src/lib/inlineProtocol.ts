import { matchesDomain } from "./domain";
import { resolveMaskDomain } from "./serviceDomains";
import type { FastmailAccount, MaskedEmail, ThemeMode } from "./types";

export interface InlineAccountSummary {
  id: string;
  label: string;
  username: string;
  defaultMaskDomain?: string;
}

export interface InlineExistingMask {
  id: string;
  email: string;
  description: string;
  forDomain: string;
  accountId: string;
  accountLabel: string;
}

export type InlineRequest =
  | { type: "FME_GET_INLINE_CONTEXT"; pageUrl: string }
  | {
      type: "FME_CREATE_MASKED_EMAIL";
      accountId: string;
      forDomain: string;
      description: string;
      emailPrefix?: string;
    };

export type InlineContextResponse =
  | {
      ok: true;
      enabled: boolean;
      showExisting: boolean;
      autoPrefixAddresses: boolean;
      theme: ThemeMode;
      siteDomain: string;
      siteOrigin: string;
      suggestedDescription: string;
      accounts: InlineAccountSummary[];
      selectedAccountId: string | null;
      existingMasks: InlineExistingMask[];
    }
  | { ok: false; error: string };

export type InlineCreateResponse =
  | {
      ok: true;
      email: string;
      accountId: string;
      accountLabel: string;
      description: string;
      forDomain: string;
    }
  | { ok: false; error: string };

/**
 * Filters active (`enabled` or `pending`) masked emails matching `siteDomain`
 * across the given accounts, sorted newest-first.
 */
export function buildInlineExistingMasks(
  accounts: ReadonlyArray<Pick<FastmailAccount, "id" | "label">>,
  masksByAccount: Readonly<Record<string, readonly MaskedEmail[]>>,
  siteDomain: string,
): InlineExistingMask[] {
  const normalizedTarget = siteDomain.trim();
  if (!normalizedTarget || accounts.length === 0) {
    return [];
  }

  const matched: Array<{ item: InlineExistingMask; createdAt: string }> = [];

  for (const account of accounts) {
    const masks = masksByAccount[account.id];
    if (!masks || masks.length === 0) continue;

    for (const mask of masks) {
      if (mask.state !== "enabled" && mask.state !== "pending") {
        continue;
      }
      const resolved = resolveMaskDomain(mask);
      if (!resolved || !matchesDomain(resolved.domain, normalizedTarget)) {
        continue;
      }

      matched.push({
        createdAt: mask.createdAt,
        item: {
          id: mask.id,
          email: mask.email,
          description: mask.description,
          forDomain: mask.forDomain,
          accountId: account.id,
          accountLabel: account.label,
        },
      });
    }
  }

  matched.sort((a, b) => (b.createdAt > a.createdAt ? 1 : b.createdAt < a.createdAt ? -1 : 0));
  return matched.map((entry) => entry.item);
}
