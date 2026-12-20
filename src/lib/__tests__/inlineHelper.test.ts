import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import {
  INLINE_HOST_ORIGINS,
  INLINE_SCRIPT_ID,
  syncInlineContentScript,
} from "../inlineHelper";

const EXPECTED_DESCRIPTOR = {
  id: INLINE_SCRIPT_ID,
  js: ["content.js"],
  matches: INLINE_HOST_ORIGINS,
  runAt: "document_idle",
  allFrames: true,
  persistAcrossSessions: true,
};

function createChromeMocks(options: {
  permissionGranted?: boolean;
  registeredScripts?: Array<{ id: string }>;
} = {}) {
  const permissions = {
    contains: vi.fn(async () => options.permissionGranted ?? true),
    request: vi.fn(async () => true),
    remove: vi.fn(async () => true),
  };

  const scripting = {
    getRegisteredContentScripts: vi.fn(async () => options.registeredScripts ?? []),
    registerContentScripts: vi.fn(async () => {}),
    updateContentScripts: vi.fn(async () => {}),
    unregisterContentScripts: vi.fn(async () => {}),
  };

  vi.stubGlobal("chrome", { permissions, scripting });
  return { permissions, scripting };
}

describe("syncInlineContentScript", () => {
  let consoleErrorSpy: ReturnType<typeof vi.spyOn>;

  beforeEach(() => {
    consoleErrorSpy = vi.spyOn(console, "error").mockImplementation(() => {});
  });

  afterEach(() => {
    consoleErrorSpy.mockRestore();
    vi.unstubAllGlobals();
  });

  it("registers the content script when enabled and host permission is granted", async () => {
    const { permissions, scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [],
    });

    await syncInlineContentScript(true);

    expect(permissions.contains).toHaveBeenCalledWith({ origins: INLINE_HOST_ORIGINS });
    expect(scripting.getRegisteredContentScripts).toHaveBeenCalledWith({
      ids: [INLINE_SCRIPT_ID],
    });
    expect(scripting.registerContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(scripting.unregisterContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("updates the content script when enabled, permission is granted, and it is already registered", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });

    await syncInlineContentScript(true);

    expect(scripting.updateContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(scripting.unregisterContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("falls back to updateContentScripts without throwing when registerContentScripts reports a duplicate script ID race", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [],
    });
    scripting.registerContentScripts.mockRejectedValueOnce(
      new Error(`Duplicate script ID '${INLINE_SCRIPT_ID}'`),
    );

    await expect(syncInlineContentScript(true)).resolves.toBeUndefined();

    expect(scripting.registerContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(scripting.updateContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("falls back to updateContentScripts without throwing when registerContentScripts reports a Firefox already-registered race", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [],
    });
    scripting.registerContentScripts.mockRejectedValueOnce(
      new Error(`Content script with id "${INLINE_SCRIPT_ID}" is already registered.`),
    );

    await expect(syncInlineContentScript(true)).resolves.toBeUndefined();

    expect(scripting.registerContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(scripting.updateContentScripts).toHaveBeenCalledWith([EXPECTED_DESCRIPTOR]);
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("logs an error when registerContentScripts fails with an unexpected error", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [],
    });
    const boom = new Error("Storage quota exceeded");
    scripting.registerContentScripts.mockRejectedValueOnce(boom);

    await expect(syncInlineContentScript(true)).resolves.toBeUndefined();

    expect(scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[masquerade] Failed to sync inline content script:",
      boom,
    );
  });

  it("unregisters the content script when disabled", async () => {
    const { permissions, scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });

    await syncInlineContentScript(false);

    expect(permissions.contains).not.toHaveBeenCalled();
    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [INLINE_SCRIPT_ID],
    });
    expect(scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("unregisters the content script when enabled but host permission is missing", async () => {
    const { permissions, scripting } = createChromeMocks({
      permissionGranted: false,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });

    await syncInlineContentScript(true);

    expect(permissions.contains).toHaveBeenCalledWith({ origins: INLINE_HOST_ORIGINS });
    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [INLINE_SCRIPT_ID],
    });
    expect(scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("does nothing when disabled or permission is missing and script is not registered", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: false,
      registeredScripts: [],
    });

    await syncInlineContentScript(false);
    await syncInlineContentScript(true);

    expect(scripting.registerContentScripts).not.toHaveBeenCalled();
    expect(scripting.updateContentScripts).not.toHaveBeenCalled();
    expect(scripting.unregisterContentScripts).not.toHaveBeenCalled();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("ignores nonexistent script ID race errors during unregisterContentScripts", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });
    scripting.unregisterContentScripts.mockRejectedValueOnce(
      new Error(`Nonexistent script ID '${INLINE_SCRIPT_ID}'`),
    );

    await expect(syncInlineContentScript(false)).resolves.toBeUndefined();

    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [INLINE_SCRIPT_ID],
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("ignores Firefox does-not-exist race errors during unregisterContentScripts", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });
    scripting.unregisterContentScripts.mockRejectedValueOnce(
      new Error(`Content script with id "${INLINE_SCRIPT_ID}" does not exist.`),
    );

    await expect(syncInlineContentScript(false)).resolves.toBeUndefined();

    expect(scripting.unregisterContentScripts).toHaveBeenCalledWith({
      ids: [INLINE_SCRIPT_ID],
    });
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });

  it("logs an error when unregisterContentScripts fails with an unexpected error", async () => {
    const { scripting } = createChromeMocks({
      permissionGranted: true,
      registeredScripts: [{ id: INLINE_SCRIPT_ID }],
    });
    const boom = new Error("Internal scripting failure");
    scripting.unregisterContentScripts.mockRejectedValueOnce(boom);

    await expect(syncInlineContentScript(false)).resolves.toBeUndefined();

    expect(consoleErrorSpy).toHaveBeenCalledWith(
      "[masquerade] Failed to sync inline content script:",
      boom,
    );
  });

  it("is a no-op when chrome.scripting is unavailable", async () => {
    vi.stubGlobal("chrome", undefined);

    await expect(syncInlineContentScript(true)).resolves.toBeUndefined();
    expect(consoleErrorSpy).not.toHaveBeenCalled();
  });
});
