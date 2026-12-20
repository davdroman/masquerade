export const FIREFOX_GECKO_ID = "masquerade@davdroman.github.io";
export const FIREFOX_STRICT_MIN_VERSION = "142.0";

const CHROME_ONLY_PERMISSIONS = new Set(["sidePanel", "favicon"]);

/**
 * Transforms the canonical Chrome MV3 `public/manifest.json` object into a
 * valid Firefox MV3 manifest ready for Mozilla Add-ons (AMO) and local loading.
 */
export function buildFirefoxManifest(chromeManifest) {
  const manifest = structuredClone(chromeManifest);

  if (Array.isArray(manifest.permissions)) {
    manifest.permissions = manifest.permissions.filter(
      (permission) => !CHROME_ONLY_PERMISSIONS.has(permission),
    );
  }

  const defaultPanel =
    manifest.side_panel?.default_path ?? "popup.html?surface=sidepanel";
  delete manifest.side_panel;

  manifest.sidebar_action = {
    default_title: manifest.action?.default_title ?? manifest.name ?? "Masquerade",
    default_panel: defaultPanel,
    ...(manifest.action?.default_icon
      ? { default_icon: structuredClone(manifest.action.default_icon) }
      : {}),
    open_at_install: false,
  };

  const serviceWorker = manifest.background?.service_worker ?? "background.js";
  manifest.background = {
    scripts: [serviceWorker],
    type: manifest.background?.type ?? "module",
  };

  manifest.browser_specific_settings = {
    gecko: {
      id: FIREFOX_GECKO_ID,
      strict_min_version: FIREFOX_STRICT_MIN_VERSION,
      data_collection_permissions: {
        required: ["none"],
      },
    },
  };

  return manifest;
}
