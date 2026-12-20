export const FIREFOX_GECKO_ID: string;
export const FIREFOX_STRICT_MIN_VERSION: string;

export interface FirefoxSidebarAction {
  default_title: string;
  default_panel: string;
  default_icon?: Record<string, string>;
  open_at_install: boolean;
}

export interface FirefoxBackground {
  scripts: string[];
  type: string;
}

export interface FirefoxManifest {
  manifest_version: number;
  default_locale?: string;
  name: string;
  version: string;
  homepage_url?: string;
  description?: string;
  permissions?: string[];
  host_permissions?: string[];
  optional_host_permissions?: string[];
  commands?: Record<string, { description?: string }>;
  action?: {
    default_title?: string;
    default_icon?: Record<string, string>;
  };
  side_panel?: undefined;
  sidebar_action: FirefoxSidebarAction;
  background: FirefoxBackground;
  icons?: Record<string, string>;
  browser_specific_settings: {
    gecko: {
      id: string;
      strict_min_version: string;
      data_collection_permissions: {
        required: string[];
      };
    };
  };
  [key: string]: unknown;
}

export function buildFirefoxManifest(
  chromeManifest: Record<string, unknown>,
): FirefoxManifest;
