const MAC_MODIFIER_GLYPHS = new Set(["⌘", "⇧", "⌥", "⌃", "⌫", "⏎", "⇥", "⎋", "↑", "↓", "←", "→"]);

const IGNORED_MODIFIER_KEYS = new Set([
  "Control",
  "Meta",
  "Alt",
  "AltGraph",
  "Shift",
  "CapsLock",
  "OS",
  "Super",
  "Fn",
  "FnLock",
  "Hyper",
  "Symbol",
  "Dead",
  "Process",
  "Unidentified",
]);

const SPECIAL_KEY_NAMES: Record<string, string> = {
  " ": "Space",
  Spacebar: "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  Delete: "Delete",
  ",": "Comma",
  ".": "Period",
};

const SPECIAL_CODE_NAMES: Record<string, string> = {
  Space: "Space",
  ArrowUp: "Up",
  ArrowDown: "Down",
  ArrowLeft: "Left",
  ArrowRight: "Right",
  Home: "Home",
  End: "End",
  PageUp: "PageUp",
  PageDown: "PageDown",
  Insert: "Insert",
  Delete: "Delete",
  Comma: "Comma",
  Period: "Period",
};

const MAC_TOKEN_MAP: Record<string, string> = {
  Command: "⌘",
  Ctrl: "⌘",
  MacCtrl: "⌃",
  Alt: "⌥",
  Shift: "⇧",
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
  Comma: ",",
  Period: ".",
};

const NON_MAC_TOKEN_MAP: Record<string, string> = {
  Up: "↑",
  Down: "↓",
  Left: "←",
  Right: "→",
  Comma: ",",
  Period: ".",
};

export type ShortcutKeyEvent = Pick<
  KeyboardEvent,
  "key" | "code" | "ctrlKey" | "metaKey" | "altKey" | "shiftKey"
>;

export type CapturedShortcutResult =
  | { kind: "ignore" }
  | { kind: "cancel" }
  | { kind: "invalid" }
  | { kind: "valid"; shortcut: string };

export function isMacPlatform(platform?: string): boolean {
  const value =
    platform ??
    (typeof navigator !== "undefined" ? navigator.platform || navigator.userAgent : "");
  return /Mac|iPhone|iPad|iPod/i.test(value);
}

/**
 * Splits a browser command shortcut string (e.g. "⇧⌘M", "⌘⇧Space", "Command+Shift+M",
 * or "Ctrl+Shift+M") into individual keycap labels for display.
 */
export function parseShortcutKeys(shortcut: string, options?: { isMac?: boolean }): string[] {
  const trimmed = shortcut.trim();
  if (!trimmed) return [];
  if (trimmed.includes("+")) {
    const tokenMap = options?.isMac ? MAC_TOKEN_MAP : NON_MAC_TOKEN_MAP;
    return trimmed
      .split("+")
      .map((part) => part.trim())
      .filter(Boolean)
      .map((part) => tokenMap[part] ?? part);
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
  if (options?.isMac) {
    return tokens.map((token) => MAC_TOKEN_MAP[token] ?? token);
  }
  return tokens.map((token) => NON_MAC_TOKEN_MAP[token] ?? token);
}

export function formatShortcutLabel(shortcut: string, options?: { isMac?: boolean }): string {
  const tokens = parseShortcutKeys(shortcut, options);
  if (tokens.length === 0) return "";
  return options?.isMac ? tokens.join("") : tokens.join("+");
}

export function getPressedModifierLabels(
  event: Pick<KeyboardEvent, "ctrlKey" | "metaKey" | "altKey" | "shiftKey">,
  isMac: boolean,
): string[] {
  const labels: string[] = [];
  if (isMac) {
    if (event.ctrlKey) labels.push("⌃");
    if (event.altKey) labels.push("⌥");
    if (event.shiftKey) labels.push("⇧");
    if (event.metaKey) labels.push("⌘");
  } else {
    if (event.ctrlKey) labels.push("Ctrl");
    if (event.altKey) labels.push("Alt");
    if (event.shiftKey) labels.push("Shift");
  }
  return labels;
}

function extractMainKey(event: ShortcutKeyEvent): { key: string; isFunctionKey: boolean } | null {
  const fnKeyMatch = /^F([1-9]|1[0-9])$/.exec(event.key) ?? /^F([1-9]|1[0-9])$/.exec(event.code);
  if (fnKeyMatch) {
    return { key: `F${fnKeyMatch[1]}`, isFunctionKey: true };
  }

  const specialFromKey = SPECIAL_KEY_NAMES[event.key];
  if (specialFromKey) {
    return { key: specialFromKey, isFunctionKey: false };
  }

  const specialFromCode = SPECIAL_CODE_NAMES[event.code];
  if (specialFromCode) {
    return { key: specialFromCode, isFunctionKey: false };
  }

  // Prefer ASCII event.key for letters/digits so non-QWERTY layouts (e.g. AZERTY, Dvorak)
  // match what the user typed, then fall back to physical event.code when Alt/Shift alters
  // event.key (e.g. macOS Option+M producing "µ" or Shift+1 producing "!").
  if (/^[a-zA-Z]$/.test(event.key)) {
    return { key: event.key.toUpperCase(), isFunctionKey: false };
  }
  if (/^[0-9]$/.test(event.key)) {
    return { key: event.key, isFunctionKey: false };
  }

  const codeLetterMatch = /^Key([A-Z])$/.exec(event.code);
  if (codeLetterMatch?.[1]) {
    return { key: codeLetterMatch[1], isFunctionKey: false };
  }

  const codeDigitMatch = /^Digit([0-9])$/.exec(event.code);
  if (codeDigitMatch?.[1]) {
    return { key: codeDigitMatch[1], isFunctionKey: false };
  }

  return null;
}

/**
 * Converts a KeyboardEvent into a WebExtension `commands.update()` shortcut string
 * accepted by Firefox and Ladybird.
 */
export function captureShortcutFromKeyboardEvent(
  event: ShortcutKeyEvent,
  isMac: boolean,
): CapturedShortcutResult {
  if (IGNORED_MODIFIER_KEYS.has(event.key)) {
    return { kind: "ignore" };
  }

  const hasAnyModifier = event.ctrlKey || event.metaKey || event.altKey || event.shiftKey;
  if (event.key === "Escape" && !hasAnyModifier) {
    return { kind: "cancel" };
  }

  const modifiers: string[] = [];
  if (isMac) {
    if (event.metaKey) modifiers.push("Command");
    if (event.ctrlKey) modifiers.push("MacCtrl");
    if (event.altKey) modifiers.push("Alt");
    if (event.shiftKey) modifiers.push("Shift");
  } else {
    if (event.metaKey) {
      return { kind: "invalid" };
    }
    if (event.ctrlKey) modifiers.push("Ctrl");
    if (event.altKey) modifiers.push("Alt");
    if (event.shiftKey) modifiers.push("Shift");
  }

  if (modifiers.length > 2) {
    return { kind: "invalid" };
  }

  const main = extractMainKey(event);
  if (!main) {
    return { kind: "invalid" };
  }

  const hasPrimaryModifier = modifiers.some((modifier) => modifier !== "Shift");
  if (!main.isFunctionKey && !hasPrimaryModifier) {
    return { kind: "invalid" };
  }

  return {
    kind: "valid",
    shortcut: [...modifiers, main.key].join("+"),
  };
}
