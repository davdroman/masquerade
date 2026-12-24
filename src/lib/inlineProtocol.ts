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

export interface InlineRect {
  left: number;
  top: number;
  right: number;
  bottom: number;
  width: number;
  height: number;
}

export type InlineSuccessContext = Extract<InlineContextResponse, { ok: true }>;

export type InlineChildFrameMessage =
  | { type: "FME_CHILD_MOUNTED"; sessionId: string }
  | { type: "FME_CHILD_RECONNECTED"; sessionId: string; mode: "pill" | "popover" }
  | { type: "FME_CHILD_FALLBACK"; sessionId: string }
  | { type: "FME_CHILD_FILL"; sessionId: string; email: string }
  | { type: "FME_CHILD_REFOCUS"; sessionId: string }
  | { type: "FME_CHILD_CLOSED"; sessionId: string; refocus: boolean };

export type InlineTopFrameMessage =
  | {
      type: "FME_TOP_SHOW_OVERLAY";
      sessionId: string;
      pingId: string;
      sourceFrameId: number;
      context: InlineSuccessContext;
      inputVisible: boolean;
    }
  | {
      type: "FME_TOP_UPDATE_RECT";
      sessionId: string;
      pingId: string;
      sourceFrameId: number;
      localRect: InlineRect;
      inputVisible: boolean;
    }
  | {
      type: "FME_TOP_HIDE_OVERLAY";
      sessionId: string;
      sourceFrameId: number;
      onlyIfUnmounted?: boolean;
    }
  | {
      type: "FME_TOP_SUSPEND_OVERLAY";
      sessionId: string;
      sourceFrameId: number;
    }
  | {
      type: "FME_TOP_RECONNECT_OVERLAY";
      pingId: string;
      sourceFrameId: number;
      inputVisible: boolean;
    }
  | {
      type: "FME_TOP_KEY_ACTION";
      sessionId: string;
      sourceFrameId: number;
      action: "arrowDown" | "escape";
    };

export type InlineDelegationRequest =
  | {
      type: "FME_IFRAME_SHOW_OVERLAY";
      sessionId: string;
      pingId: string;
      context: InlineSuccessContext;
      inputVisible: boolean;
    }
  | {
      type: "FME_IFRAME_UPDATE_RECT";
      sessionId: string;
      pingId: string;
      localRect: InlineRect;
      inputVisible: boolean;
    }
  | {
      type: "FME_IFRAME_HIDE_OVERLAY";
      sessionId: string;
      onlyIfUnmounted?: boolean;
    }
  | {
      type: "FME_IFRAME_SUSPEND_OVERLAY";
      sessionId: string;
    }
  | {
      type: "FME_IFRAME_CHECK_RECOVERY";
    }
  | {
      type: "FME_IFRAME_RECONNECT_OVERLAY";
      pingId: string;
      inputVisible: boolean;
    }
  | {
      type: "FME_IFRAME_KEY_ACTION";
      sessionId: string;
      action: "arrowDown" | "escape";
    }
  | {
      type: "FME_TOP_RECOVERY_STATE";
      active: boolean;
    }
  | {
      type: "FME_TOP_RELAY_TO_CHILD";
      targetFrameId: number;
      payload: InlineChildFrameMessage;
    };

export type InlineRelayResponse =
  | { ok: true; needsPing?: boolean; alreadyMounted?: boolean; recoveryPending?: boolean }
  | { ok: false };

export type InlineRequest =
  | { type: "FME_GET_INLINE_CONTEXT"; pageUrl: string }
  | {
      type: "FME_CREATE_MASKED_EMAIL";
      accountId: string;
      forDomain: string;
      description: string;
      emailPrefix?: string;
    }
  | InlineDelegationRequest;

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
