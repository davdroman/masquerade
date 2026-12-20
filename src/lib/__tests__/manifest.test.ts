import { describe, expect, it } from "vitest";
import enMessages from "../../../public/_locales/en/messages.json";
import chromeManifest from "../../../public/manifest.json";
import {
  buildFirefoxManifest,
  FIREFOX_GECKO_ID,
  FIREFOX_STRICT_MIN_VERSION,
} from "../../../scripts/manifest.mjs";

function collectManifestMessageKeys(value: unknown, keys: Set<string> = new Set()): Set<string> {
  if (typeof value === "string") {
    const regex = /__MSG_([A-Za-z0-9_]+)__/g;
    let match: RegExpExecArray | null;
    while ((match = regex.exec(value)) !== null) {
      if (match[1]) {
        keys.add(match[1]);
      }
    }
    return keys;
  }
  if (Array.isArray(value)) {
    for (const item of value) {
      collectManifestMessageKeys(item, keys);
    }
    return keys;
  }
  if (value && typeof value === "object") {
    for (const entry of Object.values(value)) {
      collectManifestMessageKeys(entry, keys);
    }
  }
  return keys;
}

describe("buildFirefoxManifest", () => {
  it("transforms public/manifest.json into a valid Firefox MV3 manifest", () => {
    const snapshot = structuredClone(chromeManifest);
    const firefoxManifest = buildFirefoxManifest(chromeManifest);

    // Does not mutate the input Chrome manifest.
    expect(chromeManifest).toEqual(snapshot);

    // Strips Chrome-only permissions while keeping core permissions.
    expect(firefoxManifest.permissions).not.toContain("sidePanel");
    expect(firefoxManifest.permissions).not.toContain("favicon");
    expect(firefoxManifest.permissions).toEqual([
      "storage",
      "activeTab",
      "tabs",
      "contextMenus",
      "scripting",
    ]);

    // Replaces side_panel with Firefox sidebar_action.
    expect(firefoxManifest.side_panel).toBeUndefined();
    expect(firefoxManifest.sidebar_action).toEqual({
      default_title: "Masquerade",
      default_panel: "popup.html?surface=sidepanel",
      default_icon: chromeManifest.action.default_icon,
      open_at_install: false,
    });

    // Uses background.scripts instead of background.service_worker.
    expect(firefoxManifest.background).toEqual({
      scripts: ["background.js"],
      type: "module",
    });
    expect("service_worker" in firefoxManifest.background).toBe(false);

    // Includes required Mozilla Gecko metadata and data collection declaration.
    expect(firefoxManifest.browser_specific_settings).toEqual({
      gecko: {
        id: FIREFOX_GECKO_ID,
        strict_min_version: FIREFOX_STRICT_MIN_VERSION,
        data_collection_permissions: {
          required: ["none"],
        },
      },
    });
  });

  it("ensures every __MSG_*__ key in the Firefox manifest resolves in en locale", () => {
    const firefoxManifest = buildFirefoxManifest(chromeManifest);
    const keys = collectManifestMessageKeys(firefoxManifest);

    expect(keys.size).toBeGreaterThan(0);
    for (const key of keys) {
      expect(Object.prototype.hasOwnProperty.call(enMessages, key)).toBe(true);
    }
  });
});
