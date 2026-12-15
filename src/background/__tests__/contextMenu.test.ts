import { describe, expect, it } from "vitest";
import type { FastmailAccount } from "../../lib/types";
import {
  MENU_CONFIGURE_ID,
  MENU_CREATE_PREFIX,
  MENU_ROOT_ID,
  buildContextMenuEntries,
  parseCreateAccountId,
} from "../contextMenu";

function makeAccount(id: string, label: string, username: string): FastmailAccount {
  return {
    id,
    label,
    username,
    apiToken: "token",
    jmapAccountId: `u-${id}`,
    apiUrl: "https://api.fastmail.com/jmap/api/",
    addedAt: "2026-12-01T00:00:00Z",
  };
}

describe("buildContextMenuEntries", () => {
  it("shows setup item when no accounts are configured", () => {
    const entries = buildContextMenuEntries([]);
    expect(entries).toHaveLength(1);
    expect(entries[0]?.id).toBe(MENU_CONFIGURE_ID);
  });

  it("shows a single direct item when one account is configured", () => {
    const entries = buildContextMenuEntries([
      makeAccount("acc-1", "Personal", "alice@fastmail.com"),
    ]);
    expect(entries).toEqual([
      {
        id: `${MENU_CREATE_PREFIX}acc-1`,
        title: "Create Masked Email",
        contexts: ["editable"],
      },
    ]);
  });

  it("builds a parent menu with per-account choices when multiple accounts exist", () => {
    const entries = buildContextMenuEntries([
      makeAccount("acc-1", "Personal", "alice@fastmail.com"),
      makeAccount("acc-2", "work@company.com", "work@company.com"),
    ]);

    expect(entries).toEqual([
      {
        id: MENU_ROOT_ID,
        title: "Create Masked Email",
        contexts: ["editable"],
      },
      {
        id: `${MENU_CREATE_PREFIX}acc-1`,
        parentId: MENU_ROOT_ID,
        title: "Personal (alice@fastmail.com)",
        contexts: ["editable"],
      },
      {
        id: `${MENU_CREATE_PREFIX}acc-2`,
        parentId: MENU_ROOT_ID,
        title: "work@company.com",
        contexts: ["editable"],
      },
    ]);
  });
});

describe("parseCreateAccountId", () => {
  it("extracts account ID from create menu item IDs", () => {
    expect(parseCreateAccountId(`${MENU_CREATE_PREFIX}acc-42`)).toBe("acc-42");
    expect(parseCreateAccountId(MENU_ROOT_ID)).toBeNull();
    expect(parseCreateAccountId(MENU_CONFIGURE_ID)).toBeNull();
  });
});
