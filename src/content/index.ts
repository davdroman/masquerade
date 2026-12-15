import { validateEmailPrefix } from "../lib/domain";
import type {
  InlineAccountSummary,
  InlineContextResponse,
  InlineCreateResponse,
  InlineExistingMask,
  InlineRequest,
} from "../lib/inlineProtocol";
import type { ThemeMode } from "../lib/types";
import {
  isEmailFieldElement,
  isExcludedPageUrl,
  setNativeInputValue,
} from "./emailFieldDetector";

const GUARD_KEY = "__fmeInlineHelperInstalled__";
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 6;
const POPOVER_WIDTH = 320;
const TOAST_DURATION_MS = 2800;

type SuccessContext = Extract<InlineContextResponse, { ok: true }>;
type OverlayMode = "hidden" | "pill" | "popover";

const SHADOW_STYLES = `
  :host {
    all: initial;
  }

  .fme-root {
    --bg: #f4f5f5;
    --surface: #ffffff;
    --surface-hover: #f4f5f5;
    --surface-subtle: #f4f5f5;
    --surface-selected: #e6f0f8;
    --surface-highlight: #eef5fb;
    --header-bg: #e6e8ea;
    --header-border: #d6d8da;
    --header-fg: #1b1e20;
    --input-bg: #ffffff;
    --border: #d6d8da;
    --border-subtle: #e9ebee;
    --border-input: #8c949c;
    --border-input-hover: #848b91;
    --border-highlight: #0067b9;
    --border-highlight-soft: #b2d1ea;
    --text: #1b1e20;
    --text-strong: #1b1e20;
    --text-muted: #5b646c;
    --text-vsubtle: #677078;
    --accent: #0067b9;
    --accent-hover: #0360aa;
    --accent-active: #05589a;
    --accent-text: #ffffff;
    --btn-subtle-fg: #47515a;
    --btn-subtle-fg-hover: #1b1e20;
    --btn-subtle-bg-hover: rgba(51, 62, 72, 0.08);
    --danger: #b9031f;
    --danger-bar: #b9031f;
    --danger-bg: #fbf2f4;
    --danger-border: #eab4bc;
    --success: #147b33;
    --success-bar: #147b33;
    --success-bg: #f3f8f5;
    --success-border: #a1caad;
    --scrollbar-thumb: #c1c5c8;
    --shadow-pill: 0 3px 10px rgba(16, 19, 24, 0.12), 0 1px 2px rgba(16, 19, 24, 0.08);
    --shadow-popover: 0 12px 30px rgba(16, 19, 24, 0.16), 0 2px 6px rgba(16, 19, 24, 0.08);
    --select-chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%235b646c' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='17.75 9.13 12 14.88 6.25 9.13'/%3E%3C/svg%3E");

    color-scheme: light;
    font-family:
      system-ui, "Segoe UI", "Noto Sans", -apple-system, Roboto, Oxygen, Ubuntu, Cantarell,
      "Fira Sans", "Droid Sans", "Helvetica Neue", Arial, sans-serif;
    font-size: 13px;
    line-height: 1.45;
    color: var(--text);
    -webkit-font-smoothing: antialiased;
  }

  .fme-root[data-theme="dark"] {
    --bg: #1b1e20;
    --surface: #22262a;
    --surface-hover: #2d3236;
    --surface-subtle: #181b1d;
    --surface-selected: #2b3c48;
    --surface-highlight: #1d2b36;
    --header-bg: #121416;
    --header-border: #2d3236;
    --header-fg: #ffffff;
    --input-bg: #1b1e20;
    --border: #373c41;
    --border-subtle: #2d3236;
    --border-input: #636c74;
    --border-input-hover: #848b91;
    --border-highlight: #69b3e7;
    --border-highlight-soft: #436075;
    --text: #d6d8da;
    --text-strong: #eef0f2;
    --text-muted: #999ea3;
    --text-vsubtle: #8c9298;
    --accent: #69b3e7;
    --accent-hover: #71b7e8;
    --accent-active: #78bbe9;
    --accent-text: #1b1e20;
    --btn-subtle-fg: #adb1b5;
    --btn-subtle-fg-hover: #eef0f2;
    --btn-subtle-bg-hover: hsla(210, 5%, 92%, 0.12);
    --danger: #e39aa5;
    --danger-bar: #dc818f;
    --danger-bg: #3b1017;
    --danger-border: #8b2535;
    --success: #8abd99;
    --success-bar: #5bb351;
    --success-bg: #142c1b;
    --success-border: #285a37;
    --scrollbar-thumb: #454b51;
    --shadow-pill: 0 4px 14px rgba(0, 0, 0, 0.45), 0 1px 3px rgba(0, 0, 0, 0.3);
    --shadow-popover: 0 14px 36px rgba(0, 0, 0, 0.62), 0 2px 8px rgba(0, 0, 0, 0.35);
    --select-chevron: url("data:image/svg+xml,%3Csvg xmlns='http://www.w3.org/2000/svg' width='12' height='12' viewBox='0 0 24 24' fill='none' stroke='%23999ea3' stroke-width='2.2' stroke-linecap='round' stroke-linejoin='round'%3E%3Cpolyline points='17.75 9.13 12 14.88 6.25 9.13'/%3E%3C/svg%3E");

    color-scheme: dark;
  }

  .fme-root *,
  .fme-root *::before,
  .fme-root *::after {
    box-sizing: border-box;
  }

  .fme-overlay {
    position: fixed;
    top: 0;
    left: 0;
    pointer-events: auto;
    z-index: 1;
  }

  .fme-overlay[hidden] {
    display: none;
  }

  /* Compact Prompt Pill */
  .fme-pill {
    display: inline-flex;
    align-items: center;
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    box-shadow: var(--shadow-pill);
    overflow: hidden;
    max-width: calc(100vw - 16px);
    transition: border-color 120ms ease, box-shadow 120ms ease;
  }

  .fme-pill:hover {
    border-color: var(--border-highlight-soft);
  }

  .fme-pill-trigger {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--text-strong);
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.2;
    padding: 6px 8px 6px 9px;
    display: inline-flex;
    align-items: center;
    gap: 6px;
    cursor: pointer;
    white-space: nowrap;
    min-width: 0;
    transition: background-color 120ms ease;
  }

  .fme-pill-trigger:hover {
    background: var(--surface-hover);
  }

  .fme-pill-trigger:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 999px 0 0 999px;
  }

  .fme-pill-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .fme-pill-chip {
    display: inline-flex;
    align-items: center;
    padding: 1px 6px;
    border-radius: 999px;
    background: var(--surface-selected);
    border: 1px solid var(--border-highlight-soft);
    color: var(--accent);
    font-size: 11px;
    font-weight: 600;
    line-height: 1.35;
    font-variant-numeric: tabular-nums;
  }

  .fme-pill-domain {
    color: var(--text-muted);
    font-size: 11.5px;
    font-weight: 500;
    max-width: 120px;
    overflow: hidden;
    text-overflow: ellipsis;
  }

  .fme-pill-chevron {
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  .fme-pill-divider {
    width: 1px;
    height: 16px;
    background: var(--border-subtle);
    flex-shrink: 0;
  }

  .fme-pill-dismiss {
    appearance: none;
    border: 0;
    background: transparent;
    color: var(--btn-subtle-fg);
    width: 28px;
    height: 28px;
    padding: 0;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .fme-pill-dismiss:hover {
    background: var(--btn-subtle-bg-hover);
    color: var(--btn-subtle-fg-hover);
  }

  .fme-pill-dismiss:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    border-radius: 0 999px 999px 0;
  }

  /* Expanded Popover */
  .fme-popover {
    width: ${POPOVER_WIDTH}px;
    max-width: calc(100vw - 16px);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: var(--shadow-popover);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .fme-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 10px 9px 11px;
    background: var(--header-bg);
    border-bottom: 1px solid var(--header-border);
    color: var(--header-fg);
  }

  .fme-brand {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    min-width: 0;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--header-fg);
    white-space: nowrap;
  }

  .fme-header-right {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    min-width: 0;
    flex-shrink: 1;
  }

  .fme-site-badge {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 1px 7px;
    max-width: 112px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-close-btn {
    appearance: none;
    border: 1px solid transparent;
    background: transparent;
    color: var(--btn-subtle-fg);
    width: 24px;
    height: 24px;
    padding: 0;
    border-radius: 6px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    flex-shrink: 0;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .fme-close-btn:hover {
    background: var(--btn-subtle-bg-hover);
    color: var(--btn-subtle-fg-hover);
  }

  .fme-close-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .fme-body {
    padding: 11px;
    display: flex;
    flex-direction: column;
    gap: 10px;
    background: var(--surface);
  }

  .fme-section {
    display: flex;
    flex-direction: column;
    gap: 6px;
  }

  .fme-section-label {
    margin: 0;
    font-size: 10.5px;
    font-weight: 700;
    letter-spacing: 0.04em;
    text-transform: uppercase;
    color: var(--text-muted);
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
  }

  .fme-section-label-text {
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-divider {
    height: 1px;
    background: var(--border-subtle);
    margin: 0;
    border: 0;
  }

  /* Existing Masks List */
  .fme-existing-list {
    display: flex;
    flex-direction: column;
    gap: 5px;
    max-height: 204px;
    overflow-y: auto;
    scrollbar-width: thin;
    scrollbar-color: var(--scrollbar-thumb) transparent;
  }

  .fme-existing-row {
    appearance: none;
    width: 100%;
    text-align: left;
    border: 1px solid var(--border);
    border-radius: 7px;
    background: var(--surface-subtle);
    color: var(--text);
    padding: 7px 9px;
    display: flex;
    flex-direction: column;
    gap: 2px;
    cursor: pointer;
    font: inherit;
    transition: border-color 120ms ease, background-color 120ms ease;
  }

  .fme-existing-row:hover {
    background: var(--surface-highlight);
    border-color: var(--border-highlight-soft);
  }

  .fme-existing-row:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
  }

  .fme-existing-top {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 6px;
    min-width: 0;
  }

  .fme-existing-desc {
    font-size: 12.5px;
    font-weight: 600;
    color: var(--text-strong);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .fme-account-badge {
    font-size: 10.5px;
    font-weight: 600;
    color: var(--accent);
    background: var(--surface-selected);
    border: 1px solid var(--border-highlight-soft);
    border-radius: 4px;
    padding: 0 6px;
    line-height: 1.5;
    flex-shrink: 0;
    max-width: 92px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-existing-bottom {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    min-width: 0;
  }

  .fme-existing-email {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11.5px;
    color: var(--text-muted);
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
    min-width: 0;
  }

  .fme-fill-hint {
    font-size: 11px;
    font-weight: 600;
    color: var(--accent);
    flex-shrink: 0;
  }

  /* Create New Form */
  .fme-form {
    display: flex;
    flex-direction: column;
    gap: 8px;
  }

  .fme-field {
    display: flex;
    flex-direction: column;
    gap: 3px;
  }

  .fme-label {
    font-size: 11.5px;
    font-weight: 600;
    color: var(--text);
  }

  .fme-input {
    width: 100%;
    height: 31px;
    padding: 0 9px;
    border-radius: 6px;
    border: 1px solid var(--border-input);
    background-color: var(--input-bg);
    color: var(--text-strong);
    font: inherit;
    font-size: 12.5px;
    line-height: 1.3;
    transition: border-color 120ms ease;
  }

  .fme-input::placeholder {
    color: var(--text-vsubtle);
  }

  .fme-input:hover:not(:disabled) {
    border-color: var(--border-input-hover);
  }

  .fme-input:focus {
    outline: none;
    border-color: var(--accent);
  }

  .fme-input:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .fme-input:disabled {
    opacity: 0.6;
    cursor: not-allowed;
  }

  .fme-select {
    appearance: none;
    -webkit-appearance: none;
    height: auto;
    min-height: 31px;
    padding: 5px 28px 5px 9px;
    background-image: var(--select-chevron);
    background-repeat: no-repeat;
    background-position: right 8px center;
    background-size: 12px 12px;
    text-overflow: ellipsis;
    cursor: pointer;
  }

  .fme-hint {
    font-size: 11px;
    color: var(--text-muted);
    line-height: 1.4;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-hint code {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11px;
    color: var(--text-strong);
  }

  .fme-field-error {
    font-size: 11px;
    color: var(--danger);
    line-height: 1.35;
  }

  .fme-error-banner {
    border-radius: 6px;
    padding: 7px 9px;
    font-size: 11.5px;
    line-height: 1.4;
    background: var(--danger-bg);
    border: 1px solid var(--danger-border);
    border-left: 3px solid var(--danger-bar);
    color: var(--danger);
  }

  .fme-btn-primary {
    appearance: none;
    width: 100%;
    height: 33px;
    margin-top: 2px;
    border: 1px solid transparent;
    border-radius: 6px;
    background: var(--accent);
    color: var(--accent-text);
    padding: 0 12px;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    gap: 6px;
    cursor: pointer;
    white-space: nowrap;
    overflow: hidden;
    text-overflow: ellipsis;
    transition: background-color 120ms ease;
  }

  .fme-btn-primary:hover:not(:disabled) {
    background: var(--accent-hover);
  }

  .fme-btn-primary:active:not(:disabled) {
    background: var(--accent-active);
  }

  .fme-btn-primary:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 2px;
  }

  .fme-btn-primary:disabled {
    opacity: 0.55;
    cursor: not-allowed;
  }

  /* Brief Confirmation Toast */
  .fme-toast-wrap {
    position: fixed;
    bottom: 16px;
    right: 16px;
    pointer-events: auto;
    z-index: 2;
  }

  .fme-toast {
    background: var(--surface);
    color: var(--text);
    border: 1px solid var(--border);
    border-left: 3px solid var(--success-bar);
    border-radius: 8px;
    padding: 9px 12px;
    box-shadow: var(--shadow-popover);
    max-width: 340px;
    display: flex;
    flex-direction: column;
    gap: 4px;
  }

  .fme-toast-row {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 10px;
  }

  .fme-toast-title {
    display: inline-flex;
    align-items: center;
    gap: 6px;
    font-size: 12px;
    font-weight: 600;
    color: var(--accent);
  }

  .fme-toast-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .fme-toast-copy {
    appearance: none;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-strong);
    border-radius: 5px;
    padding: 2px 7px;
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    cursor: pointer;
    transition: border-color 120ms ease, background-color 120ms ease;
  }

  .fme-toast-copy:hover {
    border-color: var(--border-highlight);
    background: var(--surface-hover);
  }

  .fme-toast-email {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11.5px;
    color: var(--text-strong);
    word-break: break-all;
  }
`;

let iconCounter = 0;

function createBrandMaskSvg(size: number): SVGSVGElement {
  const maskId = `fme-domino-${++iconCounter}`;
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" viewBox="0 0 64 64" width="${size}" height="${size}" aria-hidden="true" style="display:block;flex-shrink:0;">
    <defs>
      <mask id="${maskId}">
        <rect width="64" height="64" fill="#ffffff" />
        <ellipse cx="23.0" cy="31.5" rx="4.9" ry="3.4" fill="#000000" />
        <ellipse cx="41.0" cy="31.5" rx="4.9" ry="3.4" fill="#000000" />
      </mask>
    </defs>
    <circle cx="32" cy="32" r="27.5" fill="#182232" />
    <path d="M 9.473 47.773 A 27.5 27.5 0 0 1 54.527 16.227" fill="none" stroke="#0067b9" stroke-width="6.2" stroke-linecap="butt" />
    <path d="M 54.527 16.227 A 27.5 27.5 0 0 1 9.473 47.773" fill="none" stroke="#69b3e7" stroke-width="6.2" stroke-linecap="butt" />
    <circle cx="32" cy="32" r="24.4" fill="none" stroke="rgba(255,255,255,0.09)" stroke-width="0.8" />
    <path d="M 32 22.0 C 21.5 22.0 13.0 24.5 13.0 28.2 V 34.4 C 13.0 39.2 18.6 42.6 24.4 42.6 C 27.2 42.6 29.4 41.2 30.6 39.3 C 31.3 38.2 32.7 38.2 33.4 39.3 C 34.6 41.2 36.8 42.6 39.6 42.6 C 45.4 42.6 51.0 39.2 51.0 34.4 V 28.2 C 51.0 24.5 42.5 22.0 32 22.0 Z" fill="#ffc107" mask="url(#${maskId})" />
  </svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

function createChevronDownSvg(): SVGSVGElement {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="12" height="12" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block;"><polyline points="6.25 9.13 12 14.88 17.75 9.13"/></svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

function createCloseSvg(size = 13): SVGSVGElement {
  const wrapper = document.createElement("div");
  wrapper.innerHTML = `<svg xmlns="http://www.w3.org/2000/svg" width="${size}" height="${size}" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round" aria-hidden="true" style="display:block;"><line x1="18" y1="6" x2="6" y2="18"/><line x1="6" y1="6" x2="18" y2="18"/></svg>`;
  return wrapper.firstElementChild as SVGSVGElement;
}

function getPreviewDomain(account: InlineAccountSummary | undefined): string {
  if (!account) return "";
  if (account.defaultMaskDomain) return account.defaultMaskDomain;
  const atIndex = account.username.indexOf("@");
  if (atIndex >= 0 && atIndex < account.username.length - 1) {
    return account.username.slice(atIndex + 1);
  }
  return "";
}

function formatAccountOption(account: InlineAccountSummary): string {
  if (account.defaultMaskDomain) {
    if (account.label.toLowerCase().includes(account.defaultMaskDomain.toLowerCase())) {
      return `${account.label} (@${account.defaultMaskDomain})`;
    }
    return `${account.label} · @${account.defaultMaskDomain}`;
  }
  return `${account.label} (${account.username})`;
}

function resolveTheme(mode: ThemeMode): "dark" | "light" {
  if (mode === "dark") return "dark";
  if (mode === "light") return "light";
  if (typeof window.matchMedia === "function") {
    return window.matchMedia("(prefers-color-scheme: dark)").matches ? "dark" : "light";
  }
  return "light";
}

function getDeepActiveElement(): Element | null {
  let active: Element | null = document.activeElement;
  while (active?.shadowRoot?.activeElement) {
    active = active.shadowRoot.activeElement;
  }
  return active;
}

function sendRuntimeMessage<T>(message: InlineRequest): Promise<T | null> {
  return new Promise((resolve) => {
    try {
      if (typeof chrome === "undefined" || typeof chrome.runtime?.sendMessage !== "function") {
        resolve(null);
        return;
      }
      chrome.runtime.sendMessage(message, (response: T | undefined) => {
        if (chrome.runtime.lastError) {
          resolve(null);
          return;
        }
        resolve(response ?? null);
      });
    } catch {
      resolve(null);
    }
  });
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function installInlineHelper(): void {
  const globalWindow = window as unknown as Record<string, unknown>;
  if (globalWindow[GUARD_KEY]) {
    return;
  }
  if (isExcludedPageUrl(window.location.href)) {
    return;
  }
  globalWindow[GUARD_KEY] = true;

  let suppressNextFocusTarget: HTMLInputElement | null = null;

  let host: HTMLDivElement | null = null;
  let rootEl: HTMLDivElement | null = null;
  let overlayEl: HTMLDivElement | null = null;
  let toastWrapEl: HTMLDivElement | null = null;

  let activeInput: HTMLInputElement | null = null;
  let currentContext: SuccessContext | null = null;
  let currentThemeMode: ThemeMode = "system";
  let mode: OverlayMode = "hidden";
  let requestSeq = 0;
  let repositionRaf: number | null = null;
  let toastTimer: number | null = null;

  function ensureShadowHost(): void {
    if (host && host.isConnected && rootEl && overlayEl && toastWrapEl) {
      return;
    }

    host?.remove();

    host = document.createElement("div");
    host.setAttribute("data-fme-inline-host", "true");
    host.style.cssText =
      "position:fixed;inset:0;width:0;height:0;overflow:visible;z-index:2147483647;pointer-events:none;";

    const shadow = host.attachShadow({ mode: "closed" });

    const style = document.createElement("style");
    style.textContent = SHADOW_STYLES;

    rootEl = document.createElement("div");
    rootEl.className = "fme-root";
    rootEl.dataset.theme = resolveTheme(currentThemeMode);

    overlayEl = document.createElement("div");
    overlayEl.className = "fme-overlay";
    overlayEl.hidden = true;

    toastWrapEl = document.createElement("div");
    toastWrapEl.className = "fme-toast-wrap";

    rootEl.appendChild(overlayEl);
    rootEl.appendChild(toastWrapEl);
    shadow.appendChild(style);
    shadow.appendChild(rootEl);

    (document.documentElement || document.body)?.appendChild(host);
  }

  function applyTheme(themeMode: ThemeMode): void {
    currentThemeMode = themeMode;
    if (rootEl) {
      rootEl.dataset.theme = resolveTheme(themeMode);
    }
  }

  function cleanupHostIfIdle(): void {
    if (mode === "hidden" && toastTimer === null && host) {
      host.remove();
      host = null;
      rootEl = null;
      overlayEl = null;
      toastWrapEl = null;
    }
  }

  function hideOverlay(): void {
    mode = "hidden";
    activeInput = null;
    currentContext = null;
    if (repositionRaf !== null) {
      window.cancelAnimationFrame(repositionRaf);
      repositionRaf = null;
    }
    if (overlayEl) {
      overlayEl.hidden = true;
      overlayEl.textContent = "";
      overlayEl.style.visibility = "";
      overlayEl.style.pointerEvents = "";
    }
    cleanupHostIfIdle();
  }

  function showToast(title: string, email: string): void {
    ensureShadowHost();
    if (!toastWrapEl) return;

    if (toastTimer !== null) {
      window.clearTimeout(toastTimer);
      toastTimer = null;
    }

    toastWrapEl.textContent = "";

    const toast = document.createElement("div");
    toast.className = "fme-toast";
    toast.setAttribute("role", "status");
    toast.setAttribute("aria-live", "polite");

    const topRow = document.createElement("div");
    topRow.className = "fme-toast-row";

    const titleEl = document.createElement("span");
    titleEl.className = "fme-toast-title";
    titleEl.appendChild(createBrandMaskSvg(15));
    const titleText = document.createElement("span");
    titleText.textContent = title;
    titleEl.appendChild(titleText);

    const actions = document.createElement("div");
    actions.className = "fme-toast-actions";

    const copyBtn = document.createElement("button");
    copyBtn.type = "button";
    copyBtn.className = "fme-toast-copy";
    copyBtn.textContent = "Copy";
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(email).then(
        () => {
          copyBtn.textContent = "Copied";
        },
        () => {
          copyBtn.textContent = "Failed";
        },
      );
    });

    const dismissToast = () => {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
      if (toastWrapEl) {
        toastWrapEl.textContent = "";
      }
      cleanupHostIfIdle();
    };

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fme-close-btn";
    closeBtn.setAttribute("aria-label", "Dismiss notification");
    closeBtn.appendChild(createCloseSvg(12));
    closeBtn.addEventListener("click", dismissToast);

    actions.appendChild(copyBtn);
    actions.appendChild(closeBtn);
    topRow.appendChild(titleEl);
    topRow.appendChild(actions);

    const emailEl = document.createElement("div");
    emailEl.className = "fme-toast-email";
    emailEl.textContent = email;

    toast.appendChild(topRow);
    toast.appendChild(emailEl);
    toastWrapEl.appendChild(toast);

    toastTimer = window.setTimeout(dismissToast, TOAST_DURATION_MS);
  }

  function positionOverlay(): void {
    if (mode === "hidden" || !activeInput || !overlayEl) return;

    if (!activeInput.isConnected) {
      hideOverlay();
      return;
    }

    const inputRect = activeInput.getBoundingClientRect();
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const isZeroSize = inputRect.width <= 0 || inputRect.height <= 0;
    const isOffscreen =
      inputRect.bottom < 0 ||
      inputRect.top > viewportH ||
      inputRect.right < 0 ||
      inputRect.left > viewportW;

    if (isZeroSize || isOffscreen) {
      overlayEl.style.visibility = "hidden";
      overlayEl.style.pointerEvents = "none";
      return;
    }

    overlayEl.style.visibility = "visible";
    overlayEl.style.pointerEvents = "auto";

    const overlayRect = overlayEl.getBoundingClientRect();
    const overlayW = overlayRect.width;
    const overlayH = overlayRect.height;

    const left = clamp(inputRect.left, VIEWPORT_MARGIN, viewportW - overlayW - VIEWPORT_MARGIN);

    const belowTop = inputRect.bottom + ANCHOR_GAP;
    const aboveTop = inputRect.top - overlayH - ANCHOR_GAP;
    const fitsBelow = belowTop + overlayH <= viewportH - VIEWPORT_MARGIN;
    const fitsAbove = aboveTop >= VIEWPORT_MARGIN;

    let top: number;
    if (fitsBelow) {
      top = belowTop;
    } else if (fitsAbove) {
      top = aboveTop;
    } else {
      const spaceBelow = viewportH - inputRect.bottom;
      const spaceAbove = inputRect.top;
      top =
        spaceAbove > spaceBelow
          ? clamp(aboveTop, VIEWPORT_MARGIN, viewportH - overlayH - VIEWPORT_MARGIN)
          : clamp(belowTop, VIEWPORT_MARGIN, viewportH - overlayH - VIEWPORT_MARGIN);
    }

    overlayEl.style.left = `${Math.round(left)}px`;
    overlayEl.style.top = `${Math.round(top)}px`;
  }

  function scheduleReposition(): void {
    if (mode === "hidden") return;
    if (repositionRaf !== null) return;
    repositionRaf = window.requestAnimationFrame(() => {
      repositionRaf = null;
      positionOverlay();
    });
  }

  function refocusWithoutReopening(input: HTMLInputElement): void {
    if (!input.isConnected) return;
    suppressNextFocusTarget = input;
    input.focus();
    queueMicrotask(() => {
      if (suppressNextFocusTarget === input) {
        suppressNextFocusTarget = null;
      }
    });
  }

  function completeFill(targetInput: HTMLInputElement, email: string, toastTitle: string): void {
    setNativeInputValue(targetInput, email);
    void navigator.clipboard?.writeText(email).catch(() => {});
    hideOverlay();
    refocusWithoutReopening(targetInput);
    showToast(toastTitle, email);
  }

  function renderPill(): void {
    if (!activeInput || !currentContext) return;
    ensureShadowHost();
    if (!overlayEl) return;

    applyTheme(currentContext.theme);
    mode = "pill";
    overlayEl.hidden = false;
    overlayEl.textContent = "";

    const pill = document.createElement("div");
    pill.className = "fme-pill";
    pill.setAttribute("role", "region");
    pill.setAttribute("aria-label", "Fastmail Masked Email");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "fme-pill-trigger";
    trigger.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    trigger.addEventListener("click", () => {
      renderPopover();
    });

    const iconWrap = document.createElement("span");
    iconWrap.className = "fme-pill-icon";
    iconWrap.appendChild(createBrandMaskSvg(16));
    trigger.appendChild(iconWrap);

    const existingCount = currentContext.showExisting ? currentContext.existingMasks.length : 0;

    if (existingCount > 0) {
      const label = document.createElement("span");
      label.textContent = "Masked Email";
      trigger.appendChild(label);

      const chip = document.createElement("span");
      chip.className = "fme-pill-chip";
      chip.textContent = `${existingCount} existing`;
      trigger.appendChild(chip);
    } else {
      const label = document.createElement("span");
      label.textContent = "Create Masked Email";
      trigger.appendChild(label);

      if (currentContext.accounts.length === 1 && currentContext.accounts[0]?.defaultMaskDomain) {
        const domainHint = document.createElement("span");
        domainHint.className = "fme-pill-domain";
        domainHint.textContent = `@${currentContext.accounts[0].defaultMaskDomain}`;
        trigger.appendChild(domainHint);
      }
    }

    const chevron = document.createElement("span");
    chevron.className = "fme-pill-chevron";
    chevron.appendChild(createChevronDownSvg());
    trigger.appendChild(chevron);

    const divider = document.createElement("span");
    divider.className = "fme-pill-divider";
    divider.setAttribute("aria-hidden", "true");

    const dismissBtn = document.createElement("button");
    dismissBtn.type = "button";
    dismissBtn.className = "fme-pill-dismiss";
    dismissBtn.setAttribute("aria-label", "Dismiss Masked Email helper");
    dismissBtn.title = "Dismiss";
    dismissBtn.appendChild(createCloseSvg(12));
    dismissBtn.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    dismissBtn.addEventListener("click", () => {
      hideOverlay();
    });

    pill.appendChild(trigger);
    pill.appendChild(divider);
    pill.appendChild(dismissBtn);
    overlayEl.appendChild(pill);

    positionOverlay();
  }

  function renderPopover(): void {
    if (!activeInput || !currentContext) return;
    ensureShadowHost();
    if (!overlayEl) return;

    const targetInput = activeInput;
    const context = currentContext;

    applyTheme(context.theme);
    mode = "popover";
    overlayEl.hidden = false;
    overlayEl.textContent = "";

    const popover = document.createElement("div");
    popover.className = "fme-popover";
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", "Fastmail Masked Email");

    // Header
    const header = document.createElement("div");
    header.className = "fme-header";

    const brand = document.createElement("div");
    brand.className = "fme-brand";
    brand.appendChild(createBrandMaskSvg(18));
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "Fastmail Masked Email";
    brand.appendChild(titleSpan);

    const headerRight = document.createElement("div");
    headerRight.className = "fme-header-right";

    if (context.siteDomain) {
      const siteBadge = document.createElement("span");
      siteBadge.className = "fme-site-badge";
      siteBadge.textContent = context.siteDomain;
      siteBadge.title = context.siteDomain;
      headerRight.appendChild(siteBadge);
    }

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fme-close-btn";
    closeBtn.setAttribute("aria-label", "Close Fastmail Masked Email");
    closeBtn.title = "Close (Esc)";
    closeBtn.appendChild(createCloseSvg(13));
    closeBtn.addEventListener("click", (event) => {
      hideOverlay();
      if (event.detail === 0) {
        refocusWithoutReopening(targetInput);
      }
    });
    headerRight.appendChild(closeBtn);

    header.appendChild(brand);
    header.appendChild(headerRight);
    popover.appendChild(header);

    // Body
    const body = document.createElement("div");
    body.className = "fme-body";

    const showExistingList = context.showExisting && context.existingMasks.length > 0;
    let firstExistingBtn: HTMLButtonElement | null = null;

    if (showExistingList) {
      const existingSection = document.createElement("div");
      existingSection.className = "fme-section";

      const sectionLabel = document.createElement("div");
      sectionLabel.className = "fme-section-label";
      const labelText = document.createElement("span");
      labelText.className = "fme-section-label-text";
      labelText.textContent = context.siteDomain
        ? `EXISTING FOR ${context.siteDomain.toUpperCase()}`
        : "EXISTING MASKED EMAILS";
      sectionLabel.appendChild(labelText);
      existingSection.appendChild(sectionLabel);

      const list = document.createElement("div");
      list.className = "fme-existing-list";

      context.existingMasks.forEach((mask: InlineExistingMask, index: number) => {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "fme-existing-row";
        row.addEventListener("click", () => {
          completeFill(targetInput, mask.email, "Masked email filled");
        });

        const top = document.createElement("div");
        top.className = "fme-existing-top";

        const desc = document.createElement("span");
        desc.className = "fme-existing-desc";
        desc.textContent = mask.description.trim() || mask.email;
        top.appendChild(desc);

        if (context.accounts.length > 1) {
          const accBadge = document.createElement("span");
          accBadge.className = "fme-account-badge";
          accBadge.textContent = mask.accountLabel;
          accBadge.title = mask.accountLabel;
          top.appendChild(accBadge);
        }

        const bottom = document.createElement("div");
        bottom.className = "fme-existing-bottom";

        const emailSpan = document.createElement("span");
        emailSpan.className = "fme-existing-email";
        emailSpan.textContent = mask.email;
        emailSpan.title = mask.email;

        const fillHint = document.createElement("span");
        fillHint.className = "fme-fill-hint";
        fillHint.textContent = "Fill";

        bottom.appendChild(emailSpan);
        bottom.appendChild(fillHint);

        row.appendChild(top);
        row.appendChild(bottom);
        list.appendChild(row);

        if (index === 0) {
          firstExistingBtn = row;
        }
      });

      existingSection.appendChild(list);
      body.appendChild(existingSection);

      const divider = document.createElement("hr");
      divider.className = "fme-divider";
      body.appendChild(divider);
    }

    // Create New Section
    const createSection = document.createElement("div");
    createSection.className = "fme-section";

    if (showExistingList) {
      const createLabel = document.createElement("div");
      createLabel.className = "fme-section-label";
      createLabel.textContent = "CREATE NEW";
      createSection.appendChild(createLabel);
    }

    const form = document.createElement("form");
    form.className = "fme-form";

    let selectedAccountId =
      context.selectedAccountId &&
      context.accounts.some((acc) => acc.id === context.selectedAccountId)
        ? context.selectedAccountId
        : (context.accounts[0]?.id ?? "");

    const getSelectedAccount = (): InlineAccountSummary | undefined =>
      context.accounts.find((acc) => acc.id === selectedAccountId) ?? context.accounts[0];

    let accountSelect: HTMLSelectElement | null = null;
    if (context.accounts.length > 1) {
      const accountField = document.createElement("div");
      accountField.className = "fme-field";

      const accountLabel = document.createElement("label");
      accountLabel.className = "fme-label";
      accountLabel.htmlFor = "fme-inline-account";
      accountLabel.textContent = "Account";

      accountSelect = document.createElement("select");
      accountSelect.id = "fme-inline-account";
      accountSelect.className = "fme-input fme-select";

      for (const acc of context.accounts) {
        const opt = document.createElement("option");
        opt.value = acc.id;
        opt.textContent = formatAccountOption(acc);
        accountSelect.appendChild(opt);
      }
      accountSelect.value = selectedAccountId;

      accountField.appendChild(accountLabel);
      accountField.appendChild(accountSelect);
      form.appendChild(accountField);
    }

    // Description field
    const descField = document.createElement("div");
    descField.className = "fme-field";

    const descLabel = document.createElement("label");
    descLabel.className = "fme-label";
    descLabel.htmlFor = "fme-inline-desc";
    descLabel.textContent = "Description";

    const descInput = document.createElement("input");
    descInput.id = "fme-inline-desc";
    descInput.className = "fme-input";
    descInput.type = "text";
    descInput.placeholder = "e.g. Newsletter, shopping account";
    descInput.value = context.suggestedDescription;
    descInput.autocomplete = "off";

    descField.appendChild(descLabel);
    descField.appendChild(descInput);
    form.appendChild(descField);

    // Prefix field
    const prefixField = document.createElement("div");
    prefixField.className = "fme-field";

    const prefixLabel = document.createElement("label");
    prefixLabel.className = "fme-label";
    prefixLabel.htmlFor = "fme-inline-prefix";
    prefixLabel.textContent = "Prefix (optional)";

    const prefixInput = document.createElement("input");
    prefixInput.id = "fme-inline-prefix";
    prefixInput.className = "fme-input";
    prefixInput.type = "text";
    prefixInput.placeholder = "e.g. newsletter";
    prefixInput.autocomplete = "off";
    prefixInput.spellcheck = false;

    const prefixFeedback = document.createElement("div");
    prefixFeedback.hidden = true;

    prefixField.appendChild(prefixLabel);
    prefixField.appendChild(prefixInput);
    prefixField.appendChild(prefixFeedback);
    form.appendChild(prefixField);

    // Error banner
    const errorBanner = document.createElement("div");
    errorBanner.className = "fme-error-banner";
    errorBanner.setAttribute("role", "alert");
    errorBanner.hidden = true;
    form.appendChild(errorBanner);

    // Submit CTA
    const submitBtn = document.createElement("button");
    submitBtn.type = "submit";
    submitBtn.className = "fme-btn-primary";
    form.appendChild(submitBtn);

    let submitting = false;

    const syncDynamicUi = () => {
      const account = getSelectedAccount();
      const prefixValue = prefixInput.value.trim();
      const prefixError = validateEmailPrefix(prefixValue);

      if (prefixError) {
        prefixFeedback.hidden = false;
        prefixFeedback.className = "fme-field-error";
        prefixFeedback.setAttribute("role", "alert");
        prefixFeedback.textContent = prefixError;
      } else if (prefixValue) {
        const previewDomain = getPreviewDomain(account);
        prefixFeedback.hidden = false;
        prefixFeedback.className = "fme-hint";
        prefixFeedback.removeAttribute("role");
        prefixFeedback.textContent = "";
        prefixFeedback.append("Preview: ");
        const code = document.createElement("code");
        code.textContent = previewDomain
          ? `${prefixValue}.xxxx@${previewDomain}`
          : `${prefixValue}.xxxx`;
        prefixFeedback.appendChild(code);
      } else {
        prefixFeedback.hidden = true;
        prefixFeedback.textContent = "";
      }

      if (submitting) {
        submitBtn.textContent = "Creating…";
        submitBtn.disabled = true;
      } else {
        const knownDomain = account?.defaultMaskDomain;
        submitBtn.textContent = knownDomain ? `Create & Fill @${knownDomain}` : "Create & Fill";
        submitBtn.disabled = Boolean(prefixError);
      }
    };

    accountSelect?.addEventListener("change", () => {
      selectedAccountId = accountSelect!.value;
      syncDynamicUi();
    });

    prefixInput.addEventListener("input", () => {
      const lowered = prefixInput.value.toLowerCase();
      if (lowered !== prefixInput.value) {
        const start = prefixInput.selectionStart;
        const end = prefixInput.selectionEnd;
        prefixInput.value = lowered;
        if (start !== null && end !== null) {
          prefixInput.setSelectionRange(start, end);
        }
      }
      syncDynamicUi();
      scheduleReposition();
    });

    form.addEventListener("submit", (event) => {
      event.preventDefault();
      if (submitting) return;

      const prefixValue = prefixInput.value.trim();
      if (validateEmailPrefix(prefixValue)) {
        syncDynamicUi();
        return;
      }

      const account = getSelectedAccount();
      if (!account) return;

      submitting = true;
      errorBanner.hidden = true;
      errorBanner.textContent = "";
      descInput.disabled = true;
      prefixInput.disabled = true;
      if (accountSelect) accountSelect.disabled = true;
      syncDynamicUi();

      void sendRuntimeMessage<InlineCreateResponse>({
        type: "FME_CREATE_MASKED_EMAIL",
        accountId: account.id,
        forDomain: context.siteOrigin || context.siteDomain,
        description: descInput.value.trim(),
        emailPrefix: prefixValue || undefined,
      }).then((response) => {
        if (mode !== "popover" || activeInput !== targetInput) {
          return;
        }
        if (response && response.ok) {
          completeFill(targetInput, response.email, "Masked email created & filled");
          return;
        }
        submitting = false;
        descInput.disabled = false;
        prefixInput.disabled = false;
        if (accountSelect) accountSelect.disabled = false;
        errorBanner.textContent =
          response && !response.ok
            ? response.error
            : "Could not reach Fastmail extension. Try again or reload the page.";
        errorBanner.hidden = false;
        syncDynamicUi();
        scheduleReposition();
      });
    });

    syncDynamicUi();

    createSection.appendChild(form);
    body.appendChild(createSection);
    popover.appendChild(body);
    overlayEl.appendChild(popover);

    positionOverlay();

    if (firstExistingBtn) {
      (firstExistingBtn as HTMLButtonElement).focus();
    } else {
      descInput.focus();
      const len = descInput.value.length;
      descInput.setSelectionRange(len, len);
    }
  }

  function handleCandidateFocused(target: HTMLInputElement): void {
    if (suppressNextFocusTarget === target) {
      suppressNextFocusTarget = null;
      return;
    }

    if (target === activeInput && mode !== "hidden") {
      scheduleReposition();
      return;
    }

    const seq = ++requestSeq;
    void sendRuntimeMessage<InlineContextResponse>({
      type: "FME_GET_INLINE_CONTEXT",
      pageUrl: window.location.href,
    }).then((response) => {
      if (seq !== requestSeq) return;
      if (!response || !response.ok || !response.enabled || response.accounts.length === 0) {
        if (mode !== "hidden") {
          hideOverlay();
        }
        return;
      }
      if (!target.isConnected || getDeepActiveElement() !== target) {
        return;
      }

      activeInput = target;
      currentContext = response;
      renderPill();
    });
  }

  function handleFocusIn(event: FocusEvent): void {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (host && (event.target === host || path.includes(host))) {
      return;
    }

    const rawTarget = (path.length > 0 ? path[0] : event.target) as Element | null;
    if (!isEmailFieldElement(rawTarget)) {
      if (mode !== "hidden") {
        hideOverlay();
      }
      return;
    }

    handleCandidateFocused(rawTarget);
  }

  function handlePointerDown(event: PointerEvent): void {
    if (mode === "hidden") return;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (host && (event.target === host || path.includes(host))) {
      return;
    }
    if (activeInput && (event.target === activeInput || path.includes(activeInput))) {
      return;
    }
    hideOverlay();
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (mode === "hidden" || event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();

    const wasPopover = mode === "popover";
    const targetToFocus = activeInput;
    hideOverlay();
    if (wasPopover && targetToFocus) {
      refocusWithoutReopening(targetToFocus);
    }
  }

  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("pointerdown", handlePointerDown, true);
  window.addEventListener("keydown", handleKeyDown, true);
  window.addEventListener("scroll", scheduleReposition, true);
  window.addEventListener("resize", scheduleReposition);

  if (typeof window.matchMedia === "function") {
    const colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    colorSchemeQuery.addEventListener?.("change", () => {
      if (currentThemeMode === "system" && rootEl) {
        rootEl.dataset.theme = resolveTheme("system");
      }
    });
  }

  // If the script was injected while an email field is already focused, activate immediately.
  const initiallyActive = getDeepActiveElement();
  if (isEmailFieldElement(initiallyActive)) {
    handleCandidateFocused(initiallyActive);
  }
}

installInlineHelper();
