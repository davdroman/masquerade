export interface EmailInputDescriptor {
  tagName: string;
  type: string;
  name: string;
  id: string;
  autocomplete: string;
  placeholder: string;
  ariaLabel: string;
  role: string;
  disabled: boolean;
  readOnly: boolean;
}

const EXCLUDED_AUTOCOMPLETE_TOKENS = new Set([
  "one-time-code",
  "new-password",
  "current-password",
  "cc-number",
  "cc-exp",
  "cc-csc",
]);

const SEARCH_WORD_PATTERN = /(?:^|[^a-zA-Z])(?:search|filter|query)(?:[^a-zA-Z]|$)/i;
const SEARCH_CAMEL_PATTERN =
  /(?:^|[^a-zA-Z])(?:search|filter|query)(?=[A-Z])|[a-z](?:Search|Filter|Query)(?:[^a-z]|$)/;

const EMAIL_WORD_PATTERN = /(?:^|[^a-zA-Z])e[-_]?mail(?:[-_]?address)?(?:[^a-zA-Z]|$)/i;
const EMAIL_CAMEL_PATTERN =
  /(?:^|[^a-zA-Z])e[-_]?mail(?=[A-Z])|[a-z]E[-_]?[mM]ail(?:[^a-z]|$)|(?:^|[^a-zA-Z])Email(?=[A-Z])/;

function isFastmailHostname(hostname: string): boolean {
  const lower = hostname.toLowerCase();
  return (
    lower === "fastmail.com" ||
    lower.endsWith(".fastmail.com") ||
    lower === "fastmail.fm" ||
    lower.endsWith(".fastmail.fm")
  );
}

/**
 * Returns true for non-http(s) URLs (chrome:, about:, edge:, file:, etc.)
 * and Fastmail's own domains so the inline helper never appears on them.
 */
export function isExcludedPageUrl(urlString: string): boolean {
  if (!urlString) return true;
  try {
    const parsed = new URL(urlString);
    if (parsed.protocol !== "http:" && parsed.protocol !== "https:") {
      return true;
    }
    if (!parsed.hostname) {
      return true;
    }
    return isFastmailHostname(parsed.hostname);
  } catch {
    return true;
  }
}

function looksLikeSearchBox(value: string): boolean {
  if (!value) return false;
  return SEARCH_WORD_PATTERN.test(value) || SEARCH_CAMEL_PATTERN.test(value);
}

function hasEmailHint(value: string): boolean {
  if (!value) return false;
  return EMAIL_WORD_PATTERN.test(value) || EMAIL_CAMEL_PATTERN.test(value);
}

/**
 * Pure descriptor-based check for whether an input looks like an email field.
 */
export function isEmailInputCandidate(input: EmailInputDescriptor): boolean {
  if (input.tagName.toUpperCase() !== "INPUT") {
    return false;
  }
  if (input.disabled || input.readOnly) {
    return false;
  }

  const type = input.type.trim().toLowerCase();
  if (type !== "email" && type !== "text" && type !== "") {
    return false;
  }

  if (input.role.trim().toLowerCase() === "searchbox") {
    return false;
  }

  const autocompleteTokens = input.autocomplete
    .trim()
    .toLowerCase()
    .split(/\s+/)
    .filter(Boolean);

  for (const token of autocompleteTokens) {
    if (EXCLUDED_AUTOCOMPLETE_TOKENS.has(token)) {
      return false;
    }
  }

  if (type === "email") {
    return true;
  }

  const hintFields = [input.name, input.id, input.placeholder, input.ariaLabel];
  if (hintFields.some((field) => looksLikeSearchBox(field))) {
    return false;
  }

  if (autocompleteTokens.includes("email")) {
    return true;
  }

  return hintFields.some((field) => hasEmailHint(field));
}

function getAssociatedLabelText(el: HTMLInputElement): string {
  const parts: string[] = [];
  const ariaLabel = el.getAttribute("aria-label");
  if (ariaLabel) parts.push(ariaLabel);

  const labelledBy = el.getAttribute("aria-labelledby");
  if (labelledBy) {
    const root = el.getRootNode();
    const lookupRoot =
      root instanceof Document || root instanceof ShadowRoot ? root : document;
    for (const id of labelledBy.trim().split(/\s+/)) {
      if (!id) continue;
      const ref = lookupRoot.getElementById(id);
      const text = ref?.textContent?.trim();
      if (text) parts.push(text);
    }
  }

  if (el.labels && el.labels.length > 0) {
    for (const label of Array.from(el.labels)) {
      const text = label.textContent?.trim();
      if (text) parts.push(text);
    }
  }

  return parts.join(" ");
}

/**
 * DOM element check combining `isEmailInputCandidate` with visibility checks.
 * Runs cheap attribute checks first to avoid forced synchronous layout on non-email inputs.
 */
export function isEmailFieldElement(el: Element | null): el is HTMLInputElement {
  if (!el || !(el instanceof HTMLInputElement)) {
    return false;
  }

  if (
    !isEmailInputCandidate({
      tagName: el.tagName,
      type: el.getAttribute("type") ?? el.type ?? "",
      name: el.name || "",
      id: el.id || "",
      autocomplete: el.getAttribute("autocomplete") ?? "",
      placeholder: el.placeholder || "",
      ariaLabel: getAssociatedLabelText(el),
      role: el.getAttribute("role") ?? "",
      disabled: el.disabled,
      readOnly: el.readOnly,
    })
  ) {
    return false;
  }

  const rect = el.getBoundingClientRect();
  if (rect.width <= 0 || rect.height <= 0) {
    return false;
  }

  if (typeof window !== "undefined" && typeof window.getComputedStyle === "function") {
    const style = window.getComputedStyle(el);
    if (style.display === "none" || style.visibility === "hidden") {
      return false;
    }
  }

  return true;
}

/**
 * Sets an input's value via the native prototype setter and dispatches bubbling
 * `input` and `change` events so React, Vue, Angular, and Svelte forms react cleanly.
 */
export function setNativeInputValue(input: HTMLInputElement, value: string): void {
  const nativeSetter = Object.getOwnPropertyDescriptor(HTMLInputElement.prototype, "value")?.set;
  if (nativeSetter) {
    nativeSetter.call(input, value);
  } else {
    input.value = value;
  }
  input.dispatchEvent(new Event("input", { bubbles: true, composed: true }));
  input.dispatchEvent(new Event("change", { bubbles: true, composed: true }));
}
