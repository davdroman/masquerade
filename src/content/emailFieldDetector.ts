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

export interface EmailReplacementDescriptor {
  id: string;
  name: string;
  autocomplete: string;
  placeholder: string;
  left: number;
  top: number;
  width: number;
  height: number;
}

function rectCenterDistance(
  a: Pick<EmailReplacementDescriptor, "left" | "top" | "width" | "height">,
  b: Pick<EmailReplacementDescriptor, "left" | "top" | "width" | "height">,
): number {
  const ax = a.left + a.width / 2;
  const ay = a.top + a.height / 2;
  const bx = b.left + b.width / 2;
  const by = b.top + b.height / 2;
  return Math.hypot(ax - bx, ay - by);
}

/**
 * Pure heuristic to match a detached email input with its hydrated/re-rendered
 * replacement in the same document. Returns the index of the best matching
 * candidate, or -1 if no conservative match exists.
 */
export function selectReplacementEmailCandidate(
  previous: EmailReplacementDescriptor,
  candidates: readonly EmailReplacementDescriptor[],
  maxDistancePx = 140,
): number {
  if (candidates.length === 0) return -1;

  if (previous.id) {
    const idx = candidates.findIndex((c) => c.id === previous.id);
    if (idx >= 0) return idx;
  }

  if (previous.name) {
    const matches = candidates
      .map((c, idx) => ({ c, idx }))
      .filter(({ c }) => c.name === previous.name);
    if (matches.length === 1) return matches[0]!.idx;
    if (matches.length > 1) {
      matches.sort((a, b) => rectCenterDistance(previous, a.c) - rectCenterDistance(previous, b.c));
      return matches[0]!.idx;
    }
  }

  if (previous.placeholder || previous.autocomplete) {
    const matches = candidates
      .map((c, idx) => ({ c, idx, dist: rectCenterDistance(previous, c) }))
      .filter(
        ({ c, dist }) =>
          dist <= maxDistancePx &&
          ((previous.placeholder && c.placeholder === previous.placeholder) ||
            (previous.autocomplete && c.autocomplete === previous.autocomplete)),
      )
      .sort((a, b) => a.dist - b.dist);
    if (matches.length > 0) return matches[0]!.idx;
  }

  if (candidates.length === 1) {
    const dist = rectCenterDistance(previous, candidates[0]!);
    if (previous.width <= 0 || previous.height <= 0 || dist <= maxDistancePx) {
      return 0;
    }
  }

  return -1;
}

export function collectVisibleEmailFields(rootDoc: Document): HTMLInputElement[] {
  const results: HTMLInputElement[] = [];
  const visitRoot = (root: Document | ShadowRoot): void => {
    const inputs = root.querySelectorAll("input");
    for (const input of inputs) {
      if (isEmailFieldElement(input)) {
        results.push(input);
      }
    }
    const all = root.querySelectorAll("*");
    for (const el of all) {
      if (el.shadowRoot) {
        visitRoot(el.shadowRoot);
      }
    }
  };
  visitRoot(rootDoc);
  return results;
}

export function findFirstEmailFieldElement(rootDoc: Document): HTMLInputElement | null {
  const fields = collectVisibleEmailFields(rootDoc);
  return fields[0] ?? null;
}

export function findReplacementEmailInput(
  detached: HTMLInputElement,
  lastRect: { left: number; top: number; width: number; height: number } | null,
  rootDoc: Document = document,
): HTMLInputElement | null {
  const visibleFields = collectVisibleEmailFields(rootDoc);
  if (visibleFields.length === 0) return null;

  const previous: EmailReplacementDescriptor = {
    id: detached.id || "",
    name: detached.name || "",
    autocomplete: detached.getAttribute("autocomplete") ?? "",
    placeholder: detached.placeholder || "",
    left: lastRect?.left ?? 0,
    top: lastRect?.top ?? 0,
    width: lastRect?.width ?? 0,
    height: lastRect?.height ?? 0,
  };

  const candidateDescriptors: EmailReplacementDescriptor[] = visibleFields.map((el) => {
    const rect = el.getBoundingClientRect();
    return {
      id: el.id || "",
      name: el.name || "",
      autocomplete: el.getAttribute("autocomplete") ?? "",
      placeholder: el.placeholder || "",
      left: rect.left,
      top: rect.top,
      width: rect.width,
      height: rect.height,
    };
  });

  const matchIndex = selectReplacementEmailCandidate(previous, candidateDescriptors);
  return matchIndex >= 0 ? (visibleFields[matchIndex] ?? null) : null;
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
