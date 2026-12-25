import { describe, expect, it } from "vitest";
import {
  captureShortcutFromKeyboardEvent,
  formatShortcutLabel,
  getPressedModifierLabels,
  isMacPlatform,
  parseShortcutKeys,
  type ShortcutKeyEvent,
} from "../shortcut";

function keyEvent(overrides: Partial<ShortcutKeyEvent>): ShortcutKeyEvent {
  return {
    key: "",
    code: "",
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    ...overrides,
  };
}

describe("parseShortcutKeys", () => {
  it("splits macOS modifier glyphs and trailing keys into keycap tokens", () => {
    expect(parseShortcutKeys("⇧⌘M")).toEqual(["⇧", "⌘", "M"]);
    expect(parseShortcutKeys("⌃⌥K")).toEqual(["⌃", "⌥", "K"]);
    expect(parseShortcutKeys("⌘⇧Space")).toEqual(["⌘", "⇧", "Space"]);
    expect(parseShortcutKeys("⌘⇧F1")).toEqual(["⌘", "⇧", "F1"]);
    expect(parseShortcutKeys("⌥⌘↑")).toEqual(["⌥", "⌘", "↑"]);
    expect(parseShortcutKeys("⌘⌫")).toEqual(["⌘", "⌫"]);
  });

  it("splits Windows and Linux plus-delimited shortcuts", () => {
    expect(parseShortcutKeys("Ctrl+Shift+M")).toEqual(["Ctrl", "Shift", "M"]);
    expect(parseShortcutKeys("Alt+Shift+E")).toEqual(["Alt", "Shift", "E"]);
    expect(parseShortcutKeys("Ctrl + Shift + Space")).toEqual(["Ctrl", "Shift", "Space"]);
    expect(parseShortcutKeys("Ctrl+Alt+F12")).toEqual(["Ctrl", "Alt", "F12"]);
    expect(parseShortcutKeys("Alt+Comma")).toEqual(["Alt", ","]);
    expect(parseShortcutKeys("Ctrl+Up")).toEqual(["Ctrl", "↑"]);
  });

  it("formats plus-delimited WebExtension shortcuts as macOS glyphs when isMac is true", () => {
    expect(parseShortcutKeys("Command+Shift+M", { isMac: true })).toEqual(["⌘", "⇧", "M"]);
    expect(parseShortcutKeys("MacCtrl+M", { isMac: true })).toEqual(["⌃", "M"]);
    expect(parseShortcutKeys("Alt+Shift+Period", { isMac: true })).toEqual(["⌥", "⇧", "."]);
    expect(parseShortcutKeys("Ctrl+Down", { isMac: true })).toEqual(["⌘", "↓"]);
  });

  it("handles empty and whitespace-only strings", () => {
    expect(parseShortcutKeys("")).toEqual([]);
    expect(parseShortcutKeys("   ")).toEqual([]);
    expect(parseShortcutKeys("\t\n ")).toEqual([]);
    expect(parseShortcutKeys(" + ")).toEqual([]);
  });

  it("trims surrounding whitespace around valid shortcuts", () => {
    expect(parseShortcutKeys("  ⇧⌘M  ")).toEqual(["⇧", "⌘", "M"]);
    expect(parseShortcutKeys("  Ctrl+Shift+M  ")).toEqual(["Ctrl", "Shift", "M"]);
  });
});

describe("formatShortcutLabel", () => {
  it("formats compact labels for macOS and plus-delimited labels elsewhere", () => {
    expect(formatShortcutLabel("Command+Shift+M", { isMac: true })).toBe("⌘⇧M");
    expect(formatShortcutLabel("Ctrl+Shift+M", { isMac: false })).toBe("Ctrl+Shift+M");
    expect(formatShortcutLabel("")).toBe("");
  });
});

describe("isMacPlatform", () => {
  it("detects macOS platforms", () => {
    expect(isMacPlatform("MacIntel")).toBe(true);
    expect(isMacPlatform("Win32")).toBe(false);
    expect(isMacPlatform("Linux x86_64")).toBe(false);
  });
});

describe("getPressedModifierLabels", () => {
  it("returns platform-appropriate modifier labels", () => {
    expect(
      getPressedModifierLabels(
        { ctrlKey: true, altKey: false, shiftKey: true, metaKey: true },
        true,
      ),
    ).toEqual(["⌃", "⇧", "⌘"]);
    expect(
      getPressedModifierLabels(
        { ctrlKey: true, altKey: true, shiftKey: false, metaKey: false },
        false,
      ),
    ).toEqual(["Ctrl", "Alt"]);
  });
});

describe("captureShortcutFromKeyboardEvent", () => {
  it("ignores standalone modifier keys", () => {
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "Meta", code: "MetaLeft", metaKey: true }), true),
    ).toEqual({ kind: "ignore" });
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "Shift", code: "ShiftLeft", shiftKey: true }), false),
    ).toEqual({ kind: "ignore" });
  });

  it("cancels on bare Escape", () => {
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "Escape", code: "Escape" }), true),
    ).toEqual({ kind: "cancel" });
  });

  it("captures valid macOS shortcuts including Command, MacCtrl, and Option-altered keys", () => {
    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "M", code: "KeyM", metaKey: true, shiftKey: true }),
        true,
      ),
    ).toEqual({ kind: "valid", shortcut: "Command+Shift+M" });

    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "m", code: "KeyM", ctrlKey: true }), true),
    ).toEqual({ kind: "valid", shortcut: "MacCtrl+M" });

    // macOS Option+M produces "µ" in event.key, so physical KeyM fallback must be used.
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "µ", code: "KeyM", altKey: true }), true),
    ).toEqual({ kind: "valid", shortcut: "Alt+M" });

    // Shift+Digit1 produces "!" in event.key, so Digit1 fallback must be used.
    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "!", code: "Digit1", metaKey: true, shiftKey: true }),
        true,
      ),
    ).toEqual({ kind: "valid", shortcut: "Command+Shift+1" });
  });

  it("captures valid Windows/Linux shortcuts, special keys, and function keys", () => {
    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "K", code: "KeyK", ctrlKey: true, shiftKey: true }),
        false,
      ),
    ).toEqual({ kind: "valid", shortcut: "Ctrl+Shift+K" });

    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: " ", code: "Space", altKey: true }),
        false,
      ),
    ).toEqual({ kind: "valid", shortcut: "Alt+Space" });

    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "ArrowUp", code: "ArrowUp", ctrlKey: true }),
        false,
      ),
    ).toEqual({ kind: "valid", shortcut: "Ctrl+Up" });

    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "<", code: "Comma", ctrlKey: true, shiftKey: true }),
        false,
      ),
    ).toEqual({ kind: "valid", shortcut: "Ctrl+Shift+Comma" });

    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "F12", code: "F12" }), false),
    ).toEqual({ kind: "valid", shortcut: "F12" });

    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "F13", code: "F13", shiftKey: true }),
        true,
      ),
    ).toEqual({ kind: "valid", shortcut: "Shift+F13" });
  });

  it("rejects unsupported combinations", () => {
    // Plain letter or Shift-only letter
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "m", code: "KeyM" }), true),
    ).toEqual({ kind: "invalid" });
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "M", code: "KeyM", shiftKey: true }), false),
    ).toEqual({ kind: "invalid" });

    // More than 2 modifiers
    expect(
      captureShortcutFromKeyboardEvent(
        keyEvent({ key: "M", code: "KeyM", metaKey: true, altKey: true, shiftKey: true }),
        true,
      ),
    ).toEqual({ kind: "invalid" });

    // Meta key on Windows/Linux
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "m", code: "KeyM", metaKey: true }), false),
    ).toEqual({ kind: "invalid" });

    // Unsupported keys like Tab or F20
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "Tab", code: "Tab", ctrlKey: true }), false),
    ).toEqual({ kind: "invalid" });
    expect(
      captureShortcutFromKeyboardEvent(keyEvent({ key: "F20", code: "F20" }), true),
    ).toEqual({ kind: "invalid" });
  });
});
