import enMessages from "../../public/_locales/en/messages.json";

export type MessageKey = keyof typeof enMessages;

export type MessagePart = { type: "text"; text: string } | { type: "slot"; index: number };

const FALLBACK_MESSAGES = enMessages as Record<MessageKey, { message: string }>;

/**
 * Formats a Chrome `_locales` message template using Chrome's positional
 * substitution rules (`$1`..`$9` and `$$` for a literal `$`).
 */
export function formatFallbackMessage(
  template: string,
  substitutions?: string | string[],
): string {
  const subs =
    substitutions === undefined
      ? []
      : Array.isArray(substitutions)
        ? substitutions
        : [substitutions];

  return template.replace(/\$\$|\$([1-9])/g, (match, indexStr: string | undefined) => {
    if (match === "$$") {
      return "$";
    }
    const index = Number(indexStr) - 1;
    return subs[index] ?? "";
  });
}

/**
 * Returns the localized string for `key` via `chrome.i18n.getMessage`,
 * falling back to `public/_locales/en/messages.json` in tests or harnesses
 * where `chrome.i18n` is unavailable.
 */
export function t(key: MessageKey, substitutions?: string | string[]): string {
  if (typeof chrome !== "undefined" && typeof chrome.i18n?.getMessage === "function") {
    const localized =
      substitutions === undefined
        ? chrome.i18n.getMessage(key)
        : chrome.i18n.getMessage(key, substitutions);
    if (localized) {
      return localized;
    }
  }

  const entry = FALLBACK_MESSAGES[key];
  if (!entry) {
    return key;
  }
  return formatFallbackMessage(entry.message, substitutions);
}

/**
 * Splits a localized message containing `$1`, `$2`, ... into ordered text and
 * slot parts so React elements or DOM nodes can be interpolated naturally
 * regardless of word order across languages.
 */
export function parseMessageSlots(key: MessageKey, slotCount: number): MessagePart[] {
  const markers = Array.from({ length: slotCount }, (_, i) => `__MASQ_SLOT_${i}__`);
  const formatted = t(key, markers);
  const regex = /__MASQ_SLOT_(\d+)__/g;
  const parts: MessagePart[] = [];
  let lastIndex = 0;
  let match: RegExpExecArray | null;

  while ((match = regex.exec(formatted)) !== null) {
    if (match.index > lastIndex) {
      parts.push({ type: "text", text: formatted.slice(lastIndex, match.index) });
    }
    parts.push({ type: "slot", index: Number(match[1]) });
    lastIndex = regex.lastIndex;
  }

  if (lastIndex < formatted.length) {
    parts.push({ type: "text", text: formatted.slice(lastIndex) });
  }

  return parts;
}

export function getUiLanguage(): string {
  if (typeof chrome !== "undefined" && typeof chrome.i18n?.getUILanguage === "function") {
    const lang = chrome.i18n.getUILanguage();
    if (lang) {
      return lang;
    }
  }
  if (typeof navigator !== "undefined" && navigator.language) {
    return navigator.language;
  }
  return "en";
}
