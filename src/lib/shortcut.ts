const MAC_MODIFIER_GLYPHS = new Set(["⌘", "⇧", "⌥", "⌃", "⌫", "⏎", "⇥", "⎋", "↑", "↓", "←", "→"]);

/**
 * Splits a Chrome command shortcut string (e.g. "⇧⌘M", "⌘⇧Space", or "Ctrl+Shift+M")
 * into individual keycap labels for display.
 */
export function parseShortcutKeys(shortcut: string): string[] {
  const trimmed = shortcut.trim();
  if (!trimmed) return [];
  if (trimmed.includes("+")) {
    return trimmed
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean);
  }
  const tokens: string[] = [];
  let rest = "";
  for (const ch of Array.from(trimmed)) {
    if (MAC_MODIFIER_GLYPHS.has(ch)) {
      if (rest) {
        tokens.push(rest);
        rest = "";
      }
      tokens.push(ch);
    } else if (ch.trim()) {
      rest += ch;
    }
  }
  if (rest) {
    tokens.push(rest);
  }
  return tokens;
}
