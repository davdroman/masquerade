import { t } from "../lib/i18n";
import type { FastmailAccount } from "../lib/types";

export const MENU_ROOT_ID = "fme:root";
export const MENU_CONFIGURE_ID = "fme:configure";
export const MENU_CREATE_PREFIX = "fme:create:";

export interface ContextMenuEntry {
  id: string;
  parentId?: string;
  title: string;
  contexts: NonNullable<chrome.contextMenus.CreateProperties["contexts"]>;
}

export function formatAccountMenuTitle(account: FastmailAccount): string {
  if (account.label.trim().toLowerCase() === account.username.trim().toLowerCase()) {
    return account.label;
  }
  return `${account.label} (${account.username})`;
}

/**
 * Pure builder for the right-click context menu tree.
 * - 0 accounts: single item prompting setup
 * - 1 account: single direct "Create Masked Email" action
 * - 2+ accounts: parent menu "Create Masked Email" with one submenu item per account
 */
export function buildContextMenuEntries(accounts: FastmailAccount[]): ContextMenuEntry[] {
  if (accounts.length === 0) {
    return [
      {
        id: MENU_CONFIGURE_ID,
        title: t("contextMenuConfigure"),
        contexts: ["editable"],
      },
    ];
  }

  if (accounts.length === 1) {
    const onlyAccount = accounts[0]!;
    return [
      {
        id: `${MENU_CREATE_PREFIX}${onlyAccount.id}`,
        title: t("contextMenuCreate"),
        contexts: ["editable"],
      },
    ];
  }

  return [
    {
      id: MENU_ROOT_ID,
      title: t("contextMenuCreate"),
      contexts: ["editable"],
    },
    ...accounts.map((account) => ({
      id: `${MENU_CREATE_PREFIX}${account.id}`,
      parentId: MENU_ROOT_ID,
      title: formatAccountMenuTitle(account),
      contexts: ["editable"] as NonNullable<chrome.contextMenus.CreateProperties["contexts"]>,
    })),
  ];
}

export function parseCreateAccountId(menuItemId: string | number): string | null {
  const id = String(menuItemId);
  if (!id.startsWith(MENU_CREATE_PREFIX)) return null;
  return id.slice(MENU_CREATE_PREFIX.length) || null;
}
