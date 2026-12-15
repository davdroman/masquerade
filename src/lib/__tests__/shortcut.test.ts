import { describe, expect, it } from "vitest";
import { parseShortcutKeys } from "../shortcut";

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
