export type MaskedEmailState = "enabled" | "disabled" | "pending" | "deleted";

export interface MaskedEmail {
  id: string;
  email: string;
  state: MaskedEmailState;
  forDomain: string;
  description: string;
  url: string | null;
  createdBy: string;
  createdAt: string;
  lastMessageAt: string | null;
}

export interface FastmailAccount {
  id: string;
  label: string;
  username: string;
  apiToken: string;
  jmapAccountId: string;
  apiUrl: string;
  addedAt: string;
  defaultMaskDomain?: string;
}

export interface MaskedEmailWithAccount extends MaskedEmail {
  accountId: string;
  accountLabel: string;
  accountUsername: string;
}

export interface CreateMaskedEmailInput {
  forDomain?: string;
  description?: string;
  emailPrefix?: string;
  state?: "enabled" | "pending";
}

export interface UpdateMaskedEmailInput {
  forDomain?: string;
  description?: string;
  state?: MaskedEmailState;
}

export type DisplayMode = "sidepanel" | "popup";
export type ThemeMode = "system" | "light" | "dark";

export interface ExtensionSettings {
  displayMode: DisplayMode;
  remoteFaviconFallback: boolean;
  theme: ThemeMode;
  inlineEmailHelper: boolean;
  inlineShowExisting: boolean;
  autoPrefixAddresses: boolean;
  chromeSyncEnabled: boolean;
}

export type SyncSettings = Omit<ExtensionSettings, "chromeSyncEnabled">;

export interface StorageData {
  accounts: FastmailAccount[];
  selectedAccountId: string | null;
  settings: ExtensionSettings;
}
