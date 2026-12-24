import { validateEmailPrefix } from "../lib/domain";
import { parseMessageSlots, t } from "../lib/i18n";
import type {
  InlineAccountSummary,
  InlineChildFrameMessage,
  InlineContextResponse,
  InlineCreateResponse,
  InlineExistingMask,
  InlineRect,
  InlineRelayResponse,
  InlineRequest,
  InlineTopFrameMessage,
} from "../lib/inlineProtocol";
import { derivePrefixFromDescription } from "../lib/serviceDomains";
import type { ThemeMode } from "../lib/types";
import {
  findFirstEmailFieldElement,
  findReplacementEmailInput,
  isEmailFieldElement,
  isExcludedPageUrl,
  setNativeInputValue,
} from "./emailFieldDetector";
import {
  findIframeByWindow,
  getIframeContentMetrics,
  isValidInlineRect,
  toInlineRect,
  translateRectThroughIframe,
} from "./frameGeometry";

const GUARD_KEY = "__fmeInlineHelperInstalled__";
const FRAME_PING_FIELD = "__fmeFrameOffsetPing";
const FRAME_PING_TTL_MS = 3000;
const DELEGATE_FALLBACK_MS = 800;
const INPUT_REBIND_GRACE_MS = 350;
const IFRAME_RELOAD_RECOVERY_MS = 1800;
const MAX_FRAME_HOPS = 8;
const VIEWPORT_MARGIN = 8;
const ANCHOR_GAP = 6;
const POPOVER_WIDTH = 320;
const TOAST_DURATION_MS = 2800;
const CONTEXT_CACHE_TTL_MS = 10_000;

let cachedShadowSheet: CSSStyleSheet | null | undefined;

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
    padding: 6px 10px 6px 9px;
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
    border-radius: 999px;
  }

  .fme-pill-icon {
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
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

  /* Stage 1: Existing Masks Dropdown Menu */
  .fme-menu {
    width: ${POPOVER_WIDTH}px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: var(--shadow-popover);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .fme-existing-list {
    display: flex;
    flex-direction: column;
    padding: 4px;
    gap: 2px;
    max-height: 180px;
    overflow-y: auto;
    min-height: 0;
    scrollbar-width: thin;
    scrollbar-color: var(--scrollbar-thumb) transparent;
  }

  .fme-existing-row {
    appearance: none;
    width: 100%;
    text-align: left;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--text);
    padding: 7px 9px;
    display: flex;
    align-items: center;
    gap: 9px;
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
    background: var(--surface-highlight);
  }

  .fme-row-icon {
    width: 18px;
    height: 18px;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .fme-existing-main {
    flex: 1 1 auto;
    min-width: 0;
    display: flex;
    flex-direction: column;
    gap: 1px;
  }

  .fme-existing-top {
    display: flex;
    align-items: center;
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
    padding: 0 5px;
    line-height: 1.45;
    flex-shrink: 0;
    max-width: 88px;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    padding-left: 4px;
  }

  .fme-menu-footer {
    padding: 4px;
    border-top: 1px solid var(--border-subtle);
    flex-shrink: 0;
  }

  .fme-menu-create-btn {
    appearance: none;
    width: 100%;
    text-align: left;
    border: 1px solid transparent;
    border-radius: 7px;
    background: transparent;
    color: var(--text-strong);
    padding: 7px 9px;
    display: flex;
    align-items: center;
    gap: 9px;
    cursor: pointer;
    font: inherit;
    font-size: 12.5px;
    font-weight: 600;
    line-height: 1.25;
    transition: background-color 120ms ease, color 120ms ease;
  }

  .fme-menu-create-btn:hover {
    background: var(--surface-hover);
  }

  .fme-menu-create-btn:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: -2px;
    background: var(--surface-hover);
  }

  .fme-menu-create-icon {
    width: 18px;
    height: 18px;
    border-radius: 999px;
    background: var(--surface-selected);
    border: 1px solid var(--border-highlight-soft);
    color: var(--accent);
    display: inline-flex;
    align-items: center;
    justify-content: center;
    flex-shrink: 0;
  }

  .fme-menu-create-label {
    flex: 1 1 auto;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-menu-chevron {
    color: var(--text-muted);
    display: inline-flex;
    align-items: center;
    flex-shrink: 0;
  }

  /* Stage 2: Create New Popover */
  .fme-popover {
    width: ${POPOVER_WIDTH}px;
    max-width: calc(100vw - 16px);
    max-height: calc(100vh - 16px);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 10px;
    box-shadow: var(--shadow-popover);
    overflow: hidden;
    display: flex;
    flex-direction: column;
  }

  .fme-popover:focus {
    outline: none;
  }

  .fme-header {
    display: flex;
    align-items: center;
    justify-content: space-between;
    gap: 8px;
    padding: 9px 10px;
    background: var(--header-bg);
    border-bottom: 1px solid var(--header-border);
    color: var(--header-fg);
    flex-shrink: 0;
  }

  .fme-header-left {
    display: inline-flex;
    align-items: center;
    gap: 5px;
    flex-shrink: 0;
  }

  .fme-brand {
    display: inline-flex;
    align-items: center;
    gap: 7px;
    flex-shrink: 0;
    font-size: 12.5px;
    font-weight: 600;
    letter-spacing: -0.01em;
    color: var(--header-fg);
    white-space: nowrap;
  }

  .fme-header-right {
    display: inline-flex;
    align-items: center;
    justify-content: flex-end;
    gap: 5px;
    flex: 1 1 auto;
    min-width: 0;
  }

  .fme-site-badge {
    font-size: 11px;
    font-weight: 500;
    color: var(--text-muted);
    background: var(--surface);
    border: 1px solid var(--border);
    border-radius: 999px;
    padding: 1px 7px;
    max-width: 100%;
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
  }

  .fme-icon-btn,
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

  .fme-icon-btn:hover,
  .fme-close-btn:hover {
    background: var(--btn-subtle-bg-hover);
    color: var(--btn-subtle-fg-hover);
  }

  .fme-icon-btn:focus-visible,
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
    overflow-y: auto;
    min-height: 0;
    scrollbar-width: thin;
    scrollbar-color: var(--scrollbar-thumb) transparent;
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

  .fme-input[aria-invalid="true"],
  .fme-input[aria-invalid="true"]:hover:not(:disabled),
  .fme-input[aria-invalid="true"]:focus {
    border-color: var(--danger);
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
    transition: background-color 120ms ease;
  }

  .fme-btn-label {
    min-width: 0;
    overflow: hidden;
    text-overflow: ellipsis;
    white-space: nowrap;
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
    color: var(--success);
  }

  .fme-toast-actions {
    display: inline-flex;
    align-items: center;
    gap: 4px;
    flex-shrink: 0;
  }

  .fme-toast-copy {
    appearance: none;
    min-height: 24px;
    border: 1px solid var(--border);
    background: var(--surface-subtle);
    color: var(--text-strong);
    border-radius: 5px;
    padding: 2px 7px;
    font: inherit;
    font-size: 11px;
    font-weight: 500;
    display: inline-flex;
    align-items: center;
    justify-content: center;
    cursor: pointer;
    transition: border-color 120ms ease, background-color 120ms ease;
  }

  .fme-toast-copy:hover {
    border-color: var(--border-highlight);
    background: var(--surface-hover);
  }

  .fme-toast-copy:focus-visible {
    outline: 2px solid var(--accent);
    outline-offset: 1px;
  }

  .fme-toast-email {
    font-family: ui-monospace, SFMono-Regular, Menlo, Monaco, Consolas, monospace;
    font-size: 11.5px;
    color: var(--text-strong);
    word-break: break-all;
  }

  @media (prefers-reduced-motion: reduce) {
    .fme-pill,
    .fme-pill-trigger,
    .fme-icon-btn,
    .fme-close-btn,
    .fme-existing-row,
    .fme-menu-create-btn,
    .fme-input,
    .fme-btn-primary,
    .fme-toast-copy {
      transition: none;
    }
  }
`;

const SVG_NS = "http://www.w3.org/2000/svg";
let iconCounter = 0;

function createSvgElement<K extends keyof SVGElementTagNameMap>(
  tag: K,
  attrs: Record<string, string>,
): SVGElementTagNameMap[K] {
  const el = document.createElementNS(SVG_NS, tag);
  for (const [key, value] of Object.entries(attrs)) {
    el.setAttribute(key, value);
  }
  return el;
}

function createStrokeIconSvg(size: number, strokeWidth: string): SVGSVGElement {
  return createSvgElement("svg", {
    width: String(size),
    height: String(size),
    viewBox: "0 0 24 24",
    fill: "none",
    stroke: "currentColor",
    "stroke-width": strokeWidth,
    "stroke-linecap": "round",
    "stroke-linejoin": "round",
    "aria-hidden": "true",
    style: "display:block;",
  });
}

function createBrandMaskSvg(size: number): SVGSVGElement {
  const maskId = `fme-domino-${++iconCounter}`;
  const svg = createSvgElement("svg", {
    viewBox: "0 0 64 64",
    width: String(size),
    height: String(size),
    "aria-hidden": "true",
    style: "display:block;flex-shrink:0;",
  });

  const defs = document.createElementNS(SVG_NS, "defs");
  const mask = createSvgElement("mask", { id: maskId });
  mask.append(
    createSvgElement("rect", { width: "64", height: "64", fill: "#ffffff" }),
    createSvgElement("ellipse", { cx: "23.0", cy: "31.5", rx: "4.9", ry: "3.4", fill: "#000000" }),
    createSvgElement("ellipse", { cx: "41.0", cy: "31.5", rx: "4.9", ry: "3.4", fill: "#000000" }),
  );
  defs.appendChild(mask);

  svg.append(
    defs,
    createSvgElement("circle", { cx: "32", cy: "32", r: "27.5", fill: "#182232" }),
    createSvgElement("path", {
      d: "M 9.473 47.773 A 27.5 27.5 0 0 1 54.527 16.227",
      fill: "none",
      stroke: "#0067b9",
      "stroke-width": "6.2",
      "stroke-linecap": "butt",
    }),
    createSvgElement("path", {
      d: "M 54.527 16.227 A 27.5 27.5 0 0 1 9.473 47.773",
      fill: "none",
      stroke: "#69b3e7",
      "stroke-width": "6.2",
      "stroke-linecap": "butt",
    }),
    createSvgElement("circle", {
      cx: "32",
      cy: "32",
      r: "24.4",
      fill: "none",
      stroke: "rgba(255,255,255,0.09)",
      "stroke-width": "0.8",
    }),
    createSvgElement("path", {
      d: "M 32 22.0 C 21.5 22.0 13.0 24.5 13.0 28.2 V 34.4 C 13.0 39.2 18.6 42.6 24.4 42.6 C 27.2 42.6 29.4 41.2 30.6 39.3 C 31.3 38.2 32.7 38.2 33.4 39.3 C 34.6 41.2 36.8 42.6 39.6 42.6 C 45.4 42.6 51.0 39.2 51.0 34.4 V 28.2 C 51.0 24.5 42.5 22.0 32 22.0 Z",
      fill: "#ffc107",
      mask: `url(#${maskId})`,
    }),
  );

  return svg;
}

function createChevronDownSvg(): SVGSVGElement {
  const svg = createStrokeIconSvg(12, "2.2");
  svg.appendChild(createSvgElement("polyline", { points: "6.25 9.13 12 14.88 17.75 9.13" }));
  return svg;
}

function createChevronRightSvg(): SVGSVGElement {
  const svg = createStrokeIconSvg(13, "2.2");
  svg.appendChild(createSvgElement("polyline", { points: "9.13 6.25 14.88 12 9.13 17.75" }));
  return svg;
}

function createPlusSvg(size = 11): SVGSVGElement {
  const svg = createStrokeIconSvg(size, "2.6");
  svg.append(
    createSvgElement("line", { x1: "12", y1: "5", x2: "12", y2: "19" }),
    createSvgElement("line", { x1: "5", y1: "12", x2: "19", y2: "12" }),
  );
  return svg;
}

function createArrowLeftSvg(size = 13): SVGSVGElement {
  const svg = createStrokeIconSvg(size, "2.2");
  svg.append(
    createSvgElement("line", { x1: "19", y1: "12", x2: "5", y2: "12" }),
    createSvgElement("polyline", { points: "12 19 5 12 12 5" }),
  );
  return svg;
}

function createCloseSvg(size = 13): SVGSVGElement {
  const svg = createStrokeIconSvg(size, "2.2");
  svg.append(
    createSvgElement("line", { x1: "18", y1: "6", x2: "6", y2: "18" }),
    createSvgElement("line", { x1: "6", y1: "6", x2: "18", y2: "18" }),
  );
  return svg;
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

function getShadowStyleSheet(): CSSStyleSheet | null {
  if (cachedShadowSheet !== undefined) {
    return cachedShadowSheet;
  }
  try {
    if (
      typeof CSSStyleSheet !== "undefined" &&
      typeof CSSStyleSheet.prototype.replaceSync === "function"
    ) {
      const sheet = new CSSStyleSheet();
      sheet.replaceSync(SHADOW_STYLES);
      cachedShadowSheet = sheet;
      return sheet;
    }
  } catch {
    // Fall back to <style> element when constructable stylesheets are unavailable.
  }
  cachedShadowSheet = null;
  return null;
}

function clamp(value: number, min: number, max: number): number {
  if (max < min) return min;
  return Math.min(Math.max(value, min), max);
}

function detectTopFrame(): boolean {
  try {
    return window === window.top;
  } catch {
    return false;
  }
}

function createNonce(): string {
  if (typeof crypto !== "undefined" && typeof crypto.randomUUID === "function") {
    return crypto.randomUUID();
  }
  return `${Date.now().toString(36)}-${Math.random().toString(36).slice(2)}-${Math.random().toString(36).slice(2)}`;
}

function measureLocalInput(input: HTMLInputElement): { rect: InlineRect; visible: boolean } {
  const rect = toInlineRect(input.getBoundingClientRect());
  const viewportW = window.innerWidth;
  const viewportH = window.innerHeight;
  const isZeroSize = rect.width <= 0 || rect.height <= 0;
  const isOffscreen =
    rect.bottom < 0 || rect.top > viewportH || rect.right < 0 || rect.left > viewportW;
  return { rect, visible: !isZeroSize && !isOffscreen };
}

interface FramePingPayload {
  [FRAME_PING_FIELD]: string;
  rect: InlineRect;
  visible: boolean;
  hops: number;
}

function isFramePingPayload(value: unknown): value is FramePingPayload {
  if (!value || typeof value !== "object") return false;
  const data = value as Record<string, unknown>;
  return (
    typeof data[FRAME_PING_FIELD] === "string" &&
    data[FRAME_PING_FIELD].length > 0 &&
    isValidInlineRect(data.rect) &&
    typeof data.visible === "boolean" &&
    typeof data.hops === "number" &&
    Number.isInteger(data.hops) &&
    data.hops >= 0 &&
    data.hops <= MAX_FRAME_HOPS
  );
}

interface DelegatedOverlaySession {
  sessionId: string;
  sourceFrameId: number;
  anchorIframe: HTMLIFrameElement;
  rectInAnchorIframe: InlineRect;
  lastAnchorTopRect: InlineRect | null;
  inputVisible: boolean;
  isDirectChild: boolean;
  suspended: boolean;
}

type PendingFramePing =
  | {
      kind: "show";
      sessionId: string;
      sourceFrameId: number;
      context: SuccessContext;
      inputVisible: boolean;
      expiresAt: number;
    }
  | {
      kind: "update";
      sessionId: string;
      sourceFrameId: number;
      expiresAt: number;
    }
  | {
      kind: "reconnect";
      sessionId: string;
      sourceFrameId: number;
      inputVisible: boolean;
      expiresAt: number;
    };

function installInlineHelper(): void {
  const globalWindow = window as unknown as Record<string, unknown>;
  if (globalWindow[GUARD_KEY]) {
    return;
  }
  if (isExcludedPageUrl(window.location.href)) {
    return;
  }
  globalWindow[GUARD_KEY] = true;

  const isTopFrame = detectTopFrame();
  let suppressNextFocusTarget: HTMLInputElement | null = null;
  let suppressNextFocusTimer: number | null = null;

  let host: HTMLDivElement | null = null;
  let shadowRoot: ShadowRoot | null = null;
  let rootEl: HTMLDivElement | null = null;
  let overlayEl: HTMLDivElement | null = null;
  let toastWrapEl: HTMLDivElement | null = null;

  let activeInput: HTMLInputElement | null = null;
  let lastActiveInputRect: InlineRect | null = null;
  let inputDomObserver: MutationObserver | null = null;
  let inputRebindTimer: number | null = null;
  let delegatedSession: DelegatedOverlaySession | null = null;
  let delegatedRecoveryTimer: number | null = null;
  let anchorIframeResizeObserver: ResizeObserver | null = null;
  let topIframeDomObserver: MutationObserver | null = null;
  let currentContext: SuccessContext | null = null;
  let cachedContext: SuccessContext | null = null;
  let cachedContextUrl = "";
  let cachedContextAt = 0;
  let currentThemeMode: ThemeMode = "system";
  let mode: OverlayMode = "hidden";
  let requestSeq = 0;
  let repositionRaf: number | null = null;
  let toastTimer: number | null = null;
  let toastVisible = false;
  let activeListenersAttached = false;
  let colorSchemeQuery: MediaQueryList | null = null;

  // Top-frame pending offset pings (single-use, registered via trusted runtime messages).
  const pendingPings = new Map<string, PendingFramePing>();

  // Child-frame delegation state (when this iframe has delegated its UI to the top frame).
  let delegatedToTopSessionId: string | null = null;
  let delegatedToTopMounted = false;
  let delegatedFallbackTimer: number | null = null;
  let childRectSyncRaf: number | null = null;
  let childDelegationListenersAttached = false;
  let pendingReconnectInput: HTMLInputElement | null = null;
  let reconnectWaitObserver: MutationObserver | null = null;
  let reconnectWaitTimer: number | null = null;

  function invalidateContextCache(): void {
    cachedContext = null;
    cachedContextUrl = "";
    cachedContextAt = 0;
  }

  function handleColorSchemeChange(): void {
    if (currentThemeMode === "system" && rootEl) {
      rootEl.dataset.theme = resolveTheme("system");
    }
  }

  function attachColorSchemeListener(): void {
    if (colorSchemeQuery || typeof window.matchMedia !== "function") return;
    colorSchemeQuery = window.matchMedia("(prefers-color-scheme: dark)");
    colorSchemeQuery.addEventListener?.("change", handleColorSchemeChange);
  }

  function detachColorSchemeListener(): void {
    if (!colorSchemeQuery) return;
    colorSchemeQuery.removeEventListener?.("change", handleColorSchemeChange);
    colorSchemeQuery = null;
  }

  function attachActiveListeners(): void {
    if (activeListenersAttached) return;
    activeListenersAttached = true;
    document.addEventListener("pointerdown", handlePointerDown, true);
    window.addEventListener("keydown", handleKeyDown, true);
    window.addEventListener("scroll", scheduleReposition, { capture: true, passive: true });
    window.addEventListener("resize", scheduleReposition, { passive: true });
  }

  function detachActiveListeners(): void {
    if (!activeListenersAttached) return;
    activeListenersAttached = false;
    document.removeEventListener("pointerdown", handlePointerDown, true);
    window.removeEventListener("keydown", handleKeyDown, true);
    window.removeEventListener("scroll", scheduleReposition, true);
    window.removeEventListener("resize", scheduleReposition);
  }

  function ensureShadowHost(): void {
    if (host && host.isConnected && shadowRoot && rootEl && overlayEl && toastWrapEl) {
      return;
    }

    host?.remove();

    host = document.createElement("div");
    host.setAttribute("data-fme-inline-host", "true");
    host.style.cssText =
      "position:fixed;inset:0;width:0;height:0;overflow:visible;z-index:2147483647;pointer-events:none;";

    const shadow = host.attachShadow({ mode: "closed" });
    shadowRoot = shadow;

    const sheet = getShadowStyleSheet();
    if (sheet && "adoptedStyleSheets" in shadow) {
      try {
        shadow.adoptedStyleSheets = [sheet];
      } catch {
        const style = document.createElement("style");
        style.textContent = SHADOW_STYLES;
        shadow.appendChild(style);
      }
    } else {
      const style = document.createElement("style");
      style.textContent = SHADOW_STYLES;
      shadow.appendChild(style);
    }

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
    shadow.appendChild(rootEl);

    (document.documentElement || document.body)?.appendChild(host);
    attachColorSchemeListener();
  }

  function applyTheme(themeMode: ThemeMode): void {
    currentThemeMode = themeMode;
    if (rootEl) {
      rootEl.dataset.theme = resolveTheme(themeMode);
    }
  }

  function cleanupHostIfIdle(): void {
    if (mode === "hidden" && !toastVisible && toastTimer === null && host) {
      detachColorSchemeListener();
      host.remove();
      host = null;
      shadowRoot = null;
      rootEl = null;
      overlayEl = null;
      toastWrapEl = null;
    }
  }

  function recordActiveInputRect(input: HTMLInputElement): InlineRect {
    const rect = toInlineRect(input.getBoundingClientRect());
    if (rect.width > 0 && rect.height > 0) {
      lastActiveInputRect = rect;
    }
    return rect;
  }

  function clearInputRebindTimer(): void {
    if (inputRebindTimer !== null) {
      window.clearTimeout(inputRebindTimer);
      inputRebindTimer = null;
    }
  }

  function detachInputDomObserver(): void {
    clearInputRebindTimer();
    if (inputDomObserver) {
      inputDomObserver.disconnect();
      inputDomObserver = null;
    }
  }

  function resolveLiveActiveInput(): HTMLInputElement | null {
    if (!activeInput) return null;
    if (activeInput.isConnected) {
      clearInputRebindTimer();
      recordActiveInputRect(activeInput);
      return activeInput;
    }
    const replacement = findReplacementEmailInput(activeInput, lastActiveInputRect, document);
    if (replacement) {
      activeInput = replacement;
      clearInputRebindTimer();
      recordActiveInputRect(replacement);
      return replacement;
    }
    return null;
  }

  function startInputRebindGrace(): void {
    if (inputRebindTimer !== null) return;
    inputRebindTimer = window.setTimeout(() => {
      inputRebindTimer = null;
      const rebound = resolveLiveActiveInput();
      if (rebound) {
        if (delegatedToTopSessionId) {
          scheduleChildRectSync();
        } else if (mode !== "hidden") {
          scheduleReposition();
        }
        return;
      }
      if (delegatedToTopSessionId) {
        cancelChildDelegation(true);
      } else if (mode !== "hidden") {
        hideOverlay();
      }
    }, INPUT_REBIND_GRACE_MS);
  }

  function attachInputDomObserver(): void {
    if (inputDomObserver || typeof MutationObserver !== "function") return;
    const targetNode = document.documentElement || document.body;
    if (!targetNode) return;
    inputDomObserver = new MutationObserver(() => {
      if (!activeInput || (mode === "hidden" && !delegatedToTopSessionId)) {
        return;
      }
      if (activeInput.isConnected) {
        clearInputRebindTimer();
        recordActiveInputRect(activeInput);
        return;
      }
      const rebound = resolveLiveActiveInput();
      if (rebound) {
        if (delegatedToTopSessionId) {
          scheduleChildRectSync();
        } else if (mode !== "hidden") {
          scheduleReposition();
        }
        return;
      }
      startInputRebindGrace();
    });
    inputDomObserver.observe(targetNode, { childList: true, subtree: true });
  }

  function clearDelegatedRecoveryTimer(): void {
    if (delegatedRecoveryTimer !== null) {
      window.clearTimeout(delegatedRecoveryTimer);
      delegatedRecoveryTimer = null;
    }
  }

  function detachTopDelegatedObservers(): void {
    if (anchorIframeResizeObserver) {
      anchorIframeResizeObserver.disconnect();
      anchorIframeResizeObserver = null;
    }
    if (topIframeDomObserver) {
      topIframeDomObserver.disconnect();
      topIframeDomObserver = null;
    }
  }

  function notifyTopRecoveryState(active: boolean): void {
    if (!isTopFrame) return;
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_TOP_RECOVERY_STATE",
      active,
    });
  }

  function suspendDelegatedSession(): void {
    if (!isTopFrame || !delegatedSession || mode === "hidden") return;
    if (!delegatedSession.suspended) {
      delegatedSession.suspended = true;
      notifyTopRecoveryState(true);
    }
    clearDelegatedRecoveryTimer();
    const suspendedSessionId = delegatedSession.sessionId;
    delegatedRecoveryTimer = window.setTimeout(() => {
      delegatedRecoveryTimer = null;
      if (delegatedSession && delegatedSession.sessionId === suspendedSessionId && delegatedSession.suspended) {
        hideOverlay({ notifyChild: false });
      }
    }, IFRAME_RELOAD_RECOVERY_MS);
  }

  function attachTopDelegatedObservers(iframe: HTMLIFrameElement): void {
    detachTopDelegatedObservers();
    if (typeof ResizeObserver === "function") {
      anchorIframeResizeObserver = new ResizeObserver(() => {
        if (delegatedSession && mode !== "hidden") {
          scheduleReposition();
        }
      });
      try {
        anchorIframeResizeObserver.observe(iframe);
      } catch {
        // Ignore observe failures on detached elements.
      }
    }
    if (typeof MutationObserver === "function") {
      const targetNode = document.documentElement || document.body;
      if (targetNode) {
        topIframeDomObserver = new MutationObserver(() => {
          if (!delegatedSession || mode === "hidden") return;
          if (!delegatedSession.anchorIframe.isConnected && !delegatedSession.suspended) {
            suspendDelegatedSession();
          }
        });
        topIframeDomObserver.observe(targetNode, { childList: true, subtree: true });
      }
    }
  }

  function clearReconnectWait(): void {
    if (reconnectWaitTimer !== null) {
      window.clearTimeout(reconnectWaitTimer);
      reconnectWaitTimer = null;
    }
    if (reconnectWaitObserver) {
      reconnectWaitObserver.disconnect();
      reconnectWaitObserver = null;
    }
  }

  function relayToChild(targetFrameId: number, payload: InlineChildFrameMessage): void {
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_TOP_RELAY_TO_CHILD",
      targetFrameId,
      payload,
    });
  }

  function clearDelegatedFallbackTimer(): void {
    if (delegatedFallbackTimer !== null) {
      window.clearTimeout(delegatedFallbackTimer);
      delegatedFallbackTimer = null;
    }
  }

  function detachChildDelegationListeners(): void {
    if (!childDelegationListenersAttached) return;
    childDelegationListenersAttached = false;
    document.removeEventListener("pointerdown", handleChildDelegatedPointerDown, true);
    window.removeEventListener("keydown", handleChildDelegatedKeyDown, true);
    window.removeEventListener("scroll", scheduleChildRectSync, true);
    window.removeEventListener("resize", scheduleChildRectSync);
    window.removeEventListener("pagehide", handleChildPageHide);
  }

  function attachChildDelegationListeners(): void {
    if (childDelegationListenersAttached) return;
    childDelegationListenersAttached = true;
    document.addEventListener("pointerdown", handleChildDelegatedPointerDown, true);
    window.addEventListener("keydown", handleChildDelegatedKeyDown, true);
    window.addEventListener("scroll", scheduleChildRectSync, { capture: true, passive: true });
    window.addEventListener("resize", scheduleChildRectSync, { passive: true });
    window.addEventListener("pagehide", handleChildPageHide);
  }

  function cancelChildDelegation(notifyTop: boolean): void {
    const prevSessionId = delegatedToTopSessionId;
    delegatedToTopSessionId = null;
    delegatedToTopMounted = false;
    pendingReconnectInput = null;
    clearDelegatedFallbackTimer();
    clearReconnectWait();
    if (childRectSyncRaf !== null) {
      window.cancelAnimationFrame(childRectSyncRaf);
      childRectSyncRaf = null;
    }
    detachChildDelegationListeners();
    if (mode === "hidden") {
      detachInputDomObserver();
      activeInput = null;
      lastActiveInputRect = null;
      currentContext = null;
    }
    if (notifyTop && prevSessionId) {
      void sendRuntimeMessage<InlineRelayResponse>({
        type: "FME_IFRAME_HIDE_OVERLAY",
        sessionId: prevSessionId,
      });
    }
  }

  function syncChildRectToTop(): void {
    const sessionId = delegatedToTopSessionId;
    if (!sessionId || !activeInput) return;
    const liveInput = resolveLiveActiveInput();
    if (!liveInput) {
      startInputRebindGrace();
      return;
    }

    const { rect, visible } = measureLocalInput(liveInput);
    const pingId = createNonce();
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_IFRAME_UPDATE_RECT",
      sessionId,
      pingId,
      localRect: rect,
      inputVisible: visible,
    }).then((ack) => {
      if (delegatedToTopSessionId !== sessionId) {
        return;
      }
      const currentInput = resolveLiveActiveInput();
      if (!currentInput) {
        return;
      }
      if (ack?.ok && ack.needsPing) {
        const latest = measureLocalInput(currentInput);
        try {
          window.parent.postMessage(
            {
              [FRAME_PING_FIELD]: pingId,
              rect: latest.rect,
              visible: latest.visible,
              hops: 0,
            } satisfies FramePingPayload,
            "*",
          );
        } catch {
          // Ignore cross-frame postMessage errors.
        }
      }
    });
  }

  function scheduleChildRectSync(): void {
    if (!delegatedToTopSessionId) return;
    if (childRectSyncRaf !== null) return;
    childRectSyncRaf = window.requestAnimationFrame(() => {
      childRectSyncRaf = null;
      syncChildRectToTop();
    });
  }

  function handleChildDelegatedPointerDown(event: PointerEvent): void {
    if (!delegatedToTopSessionId) return;
    const liveInput = resolveLiveActiveInput();
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (liveInput && (event.target === liveInput || path.includes(liveInput))) {
      return;
    }
    cancelChildDelegation(true);
  }

  function handleChildDelegatedKeyDown(event: KeyboardEvent): void {
    const sessionId = delegatedToTopSessionId;
    if (!sessionId) return;

    if (event.key === "Escape") {
      event.preventDefault();
      event.stopPropagation();
      cancelChildDelegation(true);
      return;
    }

    const liveInput = resolveLiveActiveInput();
    if (
      event.key === "ArrowDown" &&
      liveInput &&
      getDeepActiveElement() === liveInput
    ) {
      event.preventDefault();
      event.stopPropagation();
      void sendRuntimeMessage<InlineRelayResponse>({
        type: "FME_IFRAME_KEY_ACTION",
        sessionId,
        action: "arrowDown",
      });
    }
  }

  function handleChildPageHide(): void {
    const sessionId = delegatedToTopSessionId;
    if (!sessionId) return;
    cancelChildDelegation(false);
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_IFRAME_SUSPEND_OVERLAY",
      sessionId,
    });
  }

  function fallbackToLocalPill(target: HTMLInputElement, context: SuccessContext): void {
    const candidate = target.isConnected
      ? target
      : findReplacementEmailInput(target, lastActiveInputRect, document);
    if (!candidate || !candidate.isConnected || getDeepActiveElement() !== candidate) {
      return;
    }
    activeInput = candidate;
    recordActiveInputRect(candidate);
    currentContext = context;
    attachInputDomObserver();
    renderPill();
  }

  function startChildDelegation(target: HTMLInputElement, context: SuccessContext): void {
    if (delegatedToTopSessionId) {
      cancelChildDelegation(true);
    }
    if (mode !== "hidden") {
      hideOverlay({ notifyChild: false });
    }

    const sessionId = createNonce();
    const pingId = createNonce();
    delegatedToTopSessionId = sessionId;
    delegatedToTopMounted = false;
    activeInput = target;
    recordActiveInputRect(target);
    currentContext = context;
    attachChildDelegationListeners();
    attachInputDomObserver();

    const { visible } = measureLocalInput(target);
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_IFRAME_SHOW_OVERLAY",
      sessionId,
      pingId,
      context,
      inputVisible: visible,
    }).then((ack) => {
      if (delegatedToTopSessionId !== sessionId) {
        if (ack?.ok) {
          void sendRuntimeMessage<InlineRelayResponse>({
            type: "FME_IFRAME_HIDE_OVERLAY",
            sessionId,
          });
        }
        return;
      }

      const liveTarget = resolveLiveActiveInput();
      if (!ack?.ok) {
        cancelChildDelegation(false);
        if (liveTarget) {
          fallbackToLocalPill(liveTarget, context);
        }
        return;
      }

      if (!liveTarget || getDeepActiveElement() !== liveTarget) {
        cancelChildDelegation(true);
        return;
      }

      clearDelegatedFallbackTimer();
      delegatedFallbackTimer = window.setTimeout(() => {
        delegatedFallbackTimer = null;
        if (delegatedToTopSessionId !== sessionId || delegatedToTopMounted) {
          return;
        }
        void sendRuntimeMessage<InlineRelayResponse>({
          type: "FME_IFRAME_HIDE_OVERLAY",
          sessionId,
          onlyIfUnmounted: true,
        }).then((res) => {
          if (delegatedToTopSessionId !== sessionId || delegatedToTopMounted) {
            return;
          }
          if (res?.ok && res.alreadyMounted) {
            delegatedToTopMounted = true;
            return;
          }
          const fallbackTarget = resolveLiveActiveInput() ?? liveTarget;
          cancelChildDelegation(false);
          fallbackToLocalPill(fallbackTarget, context);
        });
      }, DELEGATE_FALLBACK_MS);

      const latest = measureLocalInput(liveTarget);
      try {
        window.parent.postMessage(
          {
            [FRAME_PING_FIELD]: pingId,
            rect: latest.rect,
            visible: latest.visible,
            hops: 0,
          } satisfies FramePingPayload,
          "*",
        );
      } catch {
        cancelChildDelegation(true);
        fallbackToLocalPill(liveTarget, context);
      }
    });
  }

  function attemptChildReconnect(emailInput: HTMLInputElement): void {
    if (isTopFrame || delegatedToTopSessionId !== null || mode !== "hidden") {
      return;
    }
    const pingId = createNonce();
    pendingReconnectInput = emailInput;
    const { visible } = measureLocalInput(emailInput);
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_IFRAME_RECONNECT_OVERLAY",
      pingId,
      inputVisible: visible,
    }).then((ack) => {
      if (!ack?.ok || pendingReconnectInput !== emailInput || !emailInput.isConnected) {
        if (pendingReconnectInput === emailInput) {
          pendingReconnectInput = null;
        }
        return;
      }
      const latest = measureLocalInput(emailInput);
      try {
        window.parent.postMessage(
          {
            [FRAME_PING_FIELD]: pingId,
            rect: latest.rect,
            visible: latest.visible,
            hops: 0,
          } satisfies FramePingPayload,
          "*",
        );
      } catch {
        pendingReconnectInput = null;
      }
    });
  }

  function hideOverlay(options?: { notifyChild?: boolean; refocusChild?: boolean }): void {
    const prevDelegated = delegatedSession;
    const hadRecovery = Boolean(prevDelegated?.suspended || delegatedRecoveryTimer !== null);
    mode = "hidden";
    activeInput = null;
    lastActiveInputRect = null;
    delegatedSession = null;
    currentContext = null;
    clearDelegatedRecoveryTimer();
    detachTopDelegatedObservers();
    if (!delegatedToTopSessionId) {
      detachInputDomObserver();
    }
    detachActiveListeners();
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
    if (hadRecovery) {
      notifyTopRecoveryState(false);
    }
    if (prevDelegated && !prevDelegated.suspended && options?.notifyChild !== false) {
      relayToChild(prevDelegated.sourceFrameId, {
        type: "FME_CHILD_CLOSED",
        sessionId: prevDelegated.sessionId,
        refocus: Boolean(options?.refocusChild),
      });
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
    copyBtn.textContent = t("copy");
    copyBtn.addEventListener("click", () => {
      navigator.clipboard?.writeText(email).then(
        () => {
          copyBtn.textContent = t("copied");
        },
        () => {
          copyBtn.textContent = t("failed");
        },
      );
    });

    let remainingMs = TOAST_DURATION_MS;
    let startedAt = Date.now();
    let isHovered = false;
    let isFocused = false;

    const clearToastTimer = () => {
      if (toastTimer !== null) {
        window.clearTimeout(toastTimer);
        toastTimer = null;
      }
    };

    const dismissToast = () => {
      clearToastTimer();
      toastVisible = false;
      if (toastWrapEl) {
        toastWrapEl.textContent = "";
      }
      cleanupHostIfIdle();
    };

    const startToastTimer = () => {
      if (!toastVisible || !toast.isConnected || isHovered || isFocused || toastTimer !== null) {
        return;
      }
      startedAt = Date.now();
      toastTimer = window.setTimeout(dismissToast, Math.max(remainingMs, 500));
    };

    const pauseToastTimer = () => {
      if (toastTimer !== null) {
        remainingMs = Math.max(0, remainingMs - (Date.now() - startedAt));
        clearToastTimer();
      }
    };

    const closeBtn = document.createElement("button");
    closeBtn.type = "button";
    closeBtn.className = "fme-close-btn";
    closeBtn.setAttribute("aria-label", t("dismissNotificationAria"));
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

    toast.addEventListener("mouseenter", () => {
      isHovered = true;
      pauseToastTimer();
    });
    toast.addEventListener("mouseleave", () => {
      isHovered = false;
      startToastTimer();
    });
    toast.addEventListener("focusin", () => {
      isFocused = true;
      pauseToastTimer();
    });
    toast.addEventListener("focusout", (event) => {
      const nextTarget = event.relatedTarget as Node | null;
      if (nextTarget && toast.contains(nextTarget)) return;
      isFocused = false;
      startToastTimer();
    });

    toastVisible = true;
    startToastTimer();
  }

  function getAnchorRectAndVisibility(): { rect: InlineRect; visible: boolean } | null {
    if (activeInput) {
      const liveInput = resolveLiveActiveInput();
      if (liveInput) {
        return {
          rect: recordActiveInputRect(liveInput),
          visible: true,
        };
      }
      if (lastActiveInputRect) {
        startInputRebindGrace();
        return {
          rect: lastActiveInputRect,
          visible: true,
        };
      }
      return null;
    }

    if (delegatedSession) {
      if (!delegatedSession.anchorIframe.isConnected) {
        if (!delegatedSession.suspended) {
          suspendDelegatedSession();
        }
        if (delegatedSession.lastAnchorTopRect) {
          return {
            rect: delegatedSession.lastAnchorTopRect,
            visible: true,
          };
        }
        return null;
      }
      const translated = translateRectThroughIframe(
        delegatedSession.rectInAnchorIframe,
        delegatedSession.inputVisible,
        getIframeContentMetrics(delegatedSession.anchorIframe),
      );
      if (translated.visible && translated.rect.width > 0 && translated.rect.height > 0) {
        delegatedSession.lastAnchorTopRect = translated.rect;
      }
      return translated;
    }

    return null;
  }

  function positionOverlay(): void {
    if (mode === "hidden" || !overlayEl || (!activeInput && !delegatedSession)) return;

    const anchor = getAnchorRectAndVisibility();
    if (!anchor) {
      hideOverlay();
      return;
    }

    const inputRect = anchor.rect;
    const viewportW = window.innerWidth;
    const viewportH = window.innerHeight;

    const isZeroSize = inputRect.width <= 0 || inputRect.height <= 0;
    const isOffscreen =
      !anchor.visible ||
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

  function clearSuppressedFocus(): void {
    suppressNextFocusTarget = null;
    if (suppressNextFocusTimer !== null) {
      window.clearTimeout(suppressNextFocusTimer);
      suppressNextFocusTimer = null;
    }
  }

  function refocusWithoutReopening(input: HTMLInputElement): void {
    if (!input.isConnected) return;
    clearSuppressedFocus();
    suppressNextFocusTarget = input;
    input.focus();
    suppressNextFocusTimer = window.setTimeout(() => {
      suppressNextFocusTimer = null;
      if (suppressNextFocusTarget === input) {
        suppressNextFocusTarget = null;
      }
    }, 50);
  }

  function completeFill(
    targetInput: HTMLInputElement | null,
    targetDelegated: DelegatedOverlaySession | null,
    email: string,
    toastTitle: string,
  ): void {
    void navigator.clipboard?.writeText(email).catch(() => {});
    if (targetDelegated) {
      relayToChild(targetDelegated.sourceFrameId, {
        type: "FME_CHILD_FILL",
        sessionId: targetDelegated.sessionId,
        email,
      });
      hideOverlay({ notifyChild: false });
      showToast(toastTitle, email);
      return;
    }
    const liveTarget =
      (targetInput && targetInput.isConnected ? targetInput : resolveLiveActiveInput()) ?? targetInput;
    if (!liveTarget || !liveTarget.isConnected) return;
    setNativeInputValue(liveTarget, email);
    hideOverlay();
    refocusWithoutReopening(liveTarget);
    showToast(toastTitle, email);
  }

  function prefersReducedMotion(): boolean {
    return (
      typeof window.matchMedia === "function" &&
      window.matchMedia("(prefers-reduced-motion: reduce)").matches
    );
  }

  interface OverlaySnapshot {
    rect: DOMRect;
    isPill: boolean;
  }

  function captureCurrentOverlaySnapshot(): OverlaySnapshot | null {
    if (!overlayEl || overlayEl.hidden) return null;
    const child = overlayEl.firstElementChild;
    if (!(child instanceof HTMLElement)) return null;
    const rect = child.getBoundingClientRect();
    return rect.width > 0 && rect.height > 0
      ? { rect, isPill: child.classList.contains("fme-pill") }
      : null;
  }

  function animateStage(
    container: HTMLElement,
    contentEls: HTMLElement[],
    prevSnapshot: OverlaySnapshot | null,
    direction: "enter" | "forward" | "back",
  ): void {
    if (prefersReducedMotion() || typeof container.animate !== "function") {
      return;
    }

    const easing = "cubic-bezier(0.22, 1, 0.36, 1)";

    if (direction === "enter" || !prevSnapshot) {
      container.animate(
        [
          { opacity: 0, transform: "translateY(-4px) scale(0.985)" },
          { opacity: 1, transform: "translateY(0) scale(1)" },
        ],
        { duration: 140, easing },
      );
      return;
    }

    const { rect: prevRect, isPill: prevIsPill } = prevSnapshot;
    const nextRect = container.getBoundingClientRect();
    if (nextRect.width <= 0 || nextRect.height <= 0) {
      return;
    }

    // Use the pill's actual painted corner radius (~height / 2) rather than "999px".
    // Interpolating from 999px -> 10px leaves border-radius > 100px mid-transition
    // while the panel expands, causing it to bulge into a capsule before snapping flat.
    const startRadiusPx = prevIsPill
      ? Math.max(10, Math.round(Math.min(prevRect.width, prevRect.height) / 2))
      : 10;

    const prevOverflow = container.style.overflow;
    container.style.overflow = "hidden";
    const morph = container.animate(
      [
        {
          width: `${Math.round(prevRect.width)}px`,
          height: `${Math.round(prevRect.height)}px`,
          borderRadius: `${startRadiusPx}px`,
        },
        {
          width: `${Math.round(nextRect.width)}px`,
          height: `${Math.round(nextRect.height)}px`,
          borderRadius: "10px",
        },
      ],
      { duration: 200, easing },
    );
    const restoreOverflow = () => {
      container.style.overflow = prevOverflow;
    };
    morph.addEventListener("finish", restoreOverflow, { once: true });
    morph.addEventListener("cancel", restoreOverflow, { once: true });

    const shiftPx = direction === "forward" ? 12 : -12;
    for (const el of contentEls) {
      if (typeof el.animate === "function") {
        el.animate(
          [
            { opacity: 0, transform: `translateX(${shiftPx}px)` },
            { opacity: 1, transform: "translateX(0)" },
          ],
          { duration: 180, easing },
        );
      }
    }
  }

  function renderPill(transition: "enter" | "back" = "enter"): void {
    if ((!activeInput && !delegatedSession) || !currentContext) return;
    ensureShadowHost();
    if (!overlayEl) return;

    const prevSnapshot = transition === "back" ? captureCurrentOverlaySnapshot() : null;
    const targetInput = activeInput;
    const targetDelegated = delegatedSession;
    const context = currentContext;

    applyTheme(context.theme);
    mode = "pill";
    attachActiveListeners();
    overlayEl.hidden = false;
    overlayEl.textContent = "";

    const hasExisting = context.showExisting && context.existingMasks.length > 0;

    if (hasExisting) {
      // Stage 1 Case B: Dropdown menu listing 1-click existing masked emails + Create new action
      const menu = document.createElement("div");
      menu.className = "fme-menu";
      menu.setAttribute("role", "menu");
      menu.setAttribute(
        "aria-label",
        context.siteDomain ? t("maskedEmailsForSiteAria", [context.siteDomain]) : "Masquerade",
      );

      const list = document.createElement("div");
      list.className = "fme-existing-list";

      for (const mask of context.existingMasks as InlineExistingMask[]) {
        const row = document.createElement("button");
        row.type = "button";
        row.className = "fme-existing-row";
        row.setAttribute("role", "menuitem");
        row.addEventListener("mousedown", (event) => {
          event.preventDefault();
        });
        row.addEventListener("click", () => {
          completeFill(targetInput, targetDelegated, mask.email, t("toastMaskedEmailFilled"));
        });

        const iconWrap = document.createElement("span");
        iconWrap.className = "fme-row-icon";
        iconWrap.appendChild(createBrandMaskSvg(16));

        const main = document.createElement("span");
        main.className = "fme-existing-main";

        const top = document.createElement("span");
        top.className = "fme-existing-top";

        const desc = document.createElement("span");
        desc.className = "fme-existing-desc";
        desc.textContent = mask.description.trim() || mask.email;
        desc.title = desc.textContent ?? "";
        top.appendChild(desc);

        if (context.accounts.length > 1) {
          const accBadge = document.createElement("span");
          accBadge.className = "fme-account-badge";
          accBadge.textContent = mask.accountLabel;
          accBadge.title = mask.accountLabel;
          top.appendChild(accBadge);
        }

        const emailSpan = document.createElement("span");
        emailSpan.className = "fme-existing-email";
        emailSpan.textContent = mask.email;
        emailSpan.title = mask.email;

        main.appendChild(top);
        main.appendChild(emailSpan);

        const fillHint = document.createElement("span");
        fillHint.className = "fme-fill-hint";
        fillHint.textContent = t("inlineFillAction");

        row.appendChild(iconWrap);
        row.appendChild(main);
        row.appendChild(fillHint);
        list.appendChild(row);
      }

      const footer = document.createElement("div");
      footer.className = "fme-menu-footer";

      const createBtn = document.createElement("button");
      createBtn.type = "button";
      createBtn.className = "fme-menu-create-btn";
      createBtn.setAttribute("role", "menuitem");
      createBtn.setAttribute("aria-haspopup", "dialog");
      createBtn.setAttribute("aria-expanded", "false");
      createBtn.addEventListener("mousedown", (event) => {
        event.preventDefault();
      });
      createBtn.addEventListener("click", (event) => {
        renderPopover(event.detail === 0);
      });

      const createIcon = document.createElement("span");
      createIcon.className = "fme-menu-create-icon";
      createIcon.appendChild(createPlusSvg(11));

      const createLabel = document.createElement("span");
      createLabel.className = "fme-menu-create-label";
      createLabel.textContent = t("inlineCreateNewAction");

      const chevron = document.createElement("span");
      chevron.className = "fme-menu-chevron";
      chevron.appendChild(createChevronRightSvg());

      createBtn.appendChild(createIcon);
      createBtn.appendChild(createLabel);
      createBtn.appendChild(chevron);
      footer.appendChild(createBtn);

      menu.appendChild(list);
      menu.appendChild(footer);
      overlayEl.appendChild(menu);

      positionOverlay();
      animateStage(menu, [list, footer], prevSnapshot, transition);
      return;
    }

    // Stage 1 Case A: Compact Create Masked Email pill (no existing masks for this site)
    const pill = document.createElement("div");
    pill.className = "fme-pill";
    pill.setAttribute("role", "region");
    pill.setAttribute("aria-label", "Masquerade");

    const trigger = document.createElement("button");
    trigger.type = "button";
    trigger.className = "fme-pill-trigger";
    trigger.setAttribute("aria-haspopup", "dialog");
    trigger.setAttribute("aria-expanded", "false");
    trigger.addEventListener("mousedown", (event) => {
      event.preventDefault();
    });
    trigger.addEventListener("click", (event) => {
      renderPopover(event.detail === 0);
    });

    const iconWrap = document.createElement("span");
    iconWrap.className = "fme-pill-icon";
    iconWrap.appendChild(createBrandMaskSvg(16));
    trigger.appendChild(iconWrap);

    const label = document.createElement("span");
    label.textContent = t("inlineCreatePillLabel");
    trigger.appendChild(label);

    if (context.accounts.length === 1 && context.accounts[0]?.defaultMaskDomain) {
      const domainHint = document.createElement("span");
      domainHint.className = "fme-pill-domain";
      domainHint.textContent = `@${context.accounts[0].defaultMaskDomain}`;
      trigger.appendChild(domainHint);
    }

    const chevron = document.createElement("span");
    chevron.className = "fme-pill-chevron";
    chevron.appendChild(createChevronDownSvg());
    trigger.appendChild(chevron);

    pill.appendChild(trigger);
    overlayEl.appendChild(pill);

    positionOverlay();
    animateStage(pill, [], null, "enter");
  }

  function renderPopover(openedViaKeyboard = false): void {
    if ((!activeInput && !delegatedSession) || !currentContext) return;
    ensureShadowHost();
    if (!overlayEl) return;

    const prevSnapshot = captureCurrentOverlaySnapshot();
    const targetInput = activeInput;
    const targetDelegated = delegatedSession;
    const context = currentContext;
    const hasExisting = context.showExisting && context.existingMasks.length > 0;

    applyTheme(context.theme);
    mode = "popover";
    attachActiveListeners();
    overlayEl.hidden = false;
    overlayEl.textContent = "";

    const popover = document.createElement("div");
    popover.className = "fme-popover";
    popover.tabIndex = -1;
    popover.setAttribute("role", "dialog");
    popover.setAttribute("aria-label", t("inlineCreatePillLabel"));

    // Header
    const header = document.createElement("div");
    header.className = "fme-header";

    const headerLeft = document.createElement("div");
    headerLeft.className = "fme-header-left";

    if (hasExisting) {
      const backBtn = document.createElement("button");
      backBtn.type = "button";
      backBtn.className = "fme-icon-btn fme-back-btn";
      backBtn.setAttribute("aria-label", t("inlineBackToExistingAria"));
      backBtn.title = t("back");
      backBtn.appendChild(createArrowLeftSvg(13));
      backBtn.addEventListener("click", (event) => {
        const viaKeyboard = event.detail === 0;
        renderPill("back");
        if (viaKeyboard) {
          const firstMenuItem = overlayEl?.querySelector<HTMLButtonElement>(".fme-menu button");
          firstMenuItem?.focus();
        } else if (targetDelegated) {
          relayToChild(targetDelegated.sourceFrameId, {
            type: "FME_CHILD_REFOCUS",
            sessionId: targetDelegated.sessionId,
          });
        } else if (targetInput) {
          refocusWithoutReopening(targetInput);
        }
      });
      headerLeft.appendChild(backBtn);
    }

    const brand = document.createElement("div");
    brand.className = "fme-brand";
    brand.appendChild(createBrandMaskSvg(18));
    const titleSpan = document.createElement("span");
    titleSpan.textContent = "Masquerade";
    brand.appendChild(titleSpan);
    headerLeft.appendChild(brand);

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
    closeBtn.className = "fme-icon-btn fme-close-btn";
    closeBtn.setAttribute("aria-label", t("inlineCloseAria"));
    closeBtn.title = t("inlineCloseTooltip");
    closeBtn.appendChild(createCloseSvg(13));
    closeBtn.addEventListener("click", (event) => {
      const shouldRefocus = event.detail === 0;
      hideOverlay({ notifyChild: true, refocusChild: shouldRefocus });
      if (shouldRefocus && targetInput) {
        refocusWithoutReopening(targetInput);
      }
    });
    headerRight.appendChild(closeBtn);

    header.appendChild(headerLeft);
    header.appendChild(headerRight);
    popover.appendChild(header);

    // Body (Create New form only)
    const body = document.createElement("div");
    body.className = "fme-body";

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
      accountLabel.textContent = t("fieldAccount");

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
    descLabel.textContent = t("fieldDescriptionOptional");

    const descInput = document.createElement("input");
    descInput.id = "fme-inline-desc";
    descInput.className = "fme-input";
    descInput.type = "text";
    descInput.placeholder = t("placeholderDescription");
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
    prefixLabel.textContent = t("fieldPrefixOptional");

    const prefixInput = document.createElement("input");
    prefixInput.id = "fme-inline-prefix";
    prefixInput.className = "fme-input";
    prefixInput.type = "text";
    prefixInput.placeholder = t("placeholderPrefixShort");
    prefixInput.autocomplete = "off";
    prefixInput.spellcheck = false;

    let prefixTouched = false;
    if (context.autoPrefixAddresses) {
      prefixInput.value = derivePrefixFromDescription(descInput.value);
    }

    const prefixFeedbackId = "fme-inline-prefix-feedback";
    const prefixFeedback = document.createElement("div");
    prefixFeedback.id = prefixFeedbackId;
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
    const submitLabel = document.createElement("span");
    submitLabel.className = "fme-btn-label";
    submitBtn.appendChild(submitLabel);
    form.appendChild(submitBtn);

    let submitting = false;

    const syncDynamicUi = () => {
      const account = getSelectedAccount();
      const prefixValue = prefixInput.value.trim();
      const prefixError = validateEmailPrefix(prefixValue);

      if (prefixError) {
        prefixInput.setAttribute("aria-invalid", "true");
        prefixInput.setAttribute("aria-describedby", prefixFeedbackId);
        prefixFeedback.hidden = false;
        prefixFeedback.className = "fme-field-error";
        prefixFeedback.setAttribute("role", "alert");
        prefixFeedback.textContent = prefixError;
      } else if (prefixValue) {
        const previewDomain = getPreviewDomain(account);
        prefixInput.setAttribute("aria-invalid", "false");
        prefixInput.setAttribute("aria-describedby", prefixFeedbackId);
        prefixFeedback.hidden = false;
        prefixFeedback.className = "fme-hint";
        prefixFeedback.removeAttribute("role");
        prefixFeedback.textContent = "";
        const code = document.createElement("code");
        code.textContent = previewDomain
          ? `${prefixValue}.1234@${previewDomain}`
          : `${prefixValue}.1234`;
        for (const part of parseMessageSlots("prefixPreview", 1)) {
          if (part.type === "text") {
            prefixFeedback.append(part.text);
          } else {
            prefixFeedback.appendChild(code);
          }
        }
      } else {
        prefixInput.setAttribute("aria-invalid", "false");
        prefixInput.removeAttribute("aria-describedby");
        prefixFeedback.hidden = true;
        prefixFeedback.textContent = "";
      }

      if (submitting) {
        submitLabel.textContent = t("creating");
        submitBtn.removeAttribute("title");
        submitBtn.disabled = true;
      } else {
        const knownDomain = account?.defaultMaskDomain;
        const labelText = knownDomain
          ? t("inlineCreateAndFillDomain", [knownDomain])
          : t("inlineCreateAndFill");
        submitLabel.textContent = labelText;
        submitBtn.title = labelText;
        submitBtn.disabled = Boolean(prefixError);
      }
    };

    accountSelect?.addEventListener("change", () => {
      selectedAccountId = accountSelect!.value;
      syncDynamicUi();
    });

    descInput.addEventListener("input", () => {
      if (context.autoPrefixAddresses && !prefixTouched) {
        const nextPrefix = derivePrefixFromDescription(descInput.value);
        if (prefixInput.value !== nextPrefix) {
          prefixInput.value = nextPrefix;
          syncDynamicUi();
          scheduleReposition();
        }
      }
    });

    prefixInput.addEventListener("input", () => {
      prefixTouched = true;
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

      invalidateContextCache();
      void sendRuntimeMessage<InlineCreateResponse>({
        type: "FME_CREATE_MASKED_EMAIL",
        accountId: account.id,
        forDomain: context.siteOrigin || context.siteDomain,
        description: descInput.value.trim(),
        emailPrefix: prefixValue || undefined,
      }).then((response) => {
        if (response && response.ok) {
          invalidateContextCache();
        }
        const stillSameAnchor = targetDelegated
          ? delegatedSession?.sessionId === targetDelegated.sessionId
          : activeInput === targetInput || (activeInput !== null && !targetInput?.isConnected);
        if (mode !== "popover" || !stillSameAnchor) {
          return;
        }
        if (response && response.ok) {
          completeFill(
            targetInput,
            targetDelegated,
            response.email,
            t("toastMaskedEmailCreatedAndFilled"),
          );
          return;
        }
        submitting = false;
        descInput.disabled = false;
        prefixInput.disabled = false;
        if (accountSelect) accountSelect.disabled = false;
        errorBanner.textContent =
          response && !response.ok
            ? response.error
            : t("errorInlineExtensionUnreachable");
        errorBanner.hidden = false;
        syncDynamicUi();
        scheduleReposition();
      });
    });

    syncDynamicUi();

    body.appendChild(form);
    popover.appendChild(body);
    overlayEl.appendChild(popover);

    positionOverlay();
    animateStage(popover, [header, body], prevSnapshot, prevSnapshot ? "forward" : "enter");

    if (openedViaKeyboard) {
      descInput.focus();
      const len = descInput.value.length;
      descInput.setSelectionRange(len, len);
    } else {
      popover.focus({ preventScroll: true });
    }
  }

  function presentForCandidate(target: HTMLInputElement, context: SuccessContext): void {
    if (!isTopFrame) {
      startChildDelegation(target, context);
      return;
    }
    if (delegatedSession) {
      hideOverlay({ notifyChild: true, refocusChild: false });
    }
    activeInput = target;
    recordActiveInputRect(target);
    currentContext = context;
    attachInputDomObserver();
    renderPill();
  }

  function handleCandidateFocused(target: HTMLInputElement): void {
    if (suppressNextFocusTarget === target) {
      clearSuppressedFocus();
      return;
    }

    if (activeInput && !activeInput.isConnected) {
      const rebound = resolveLiveActiveInput();
      if (rebound === target) {
        if (delegatedToTopSessionId !== null) {
          scheduleChildRectSync();
          return;
        }
        if (mode !== "hidden") {
          scheduleReposition();
          return;
        }
      }
    }

    if (target === activeInput && delegatedToTopSessionId !== null) {
      scheduleChildRectSync();
      return;
    }

    if (target === activeInput && mode !== "hidden") {
      scheduleReposition();
      return;
    }

    const seq = ++requestSeq;
    const pageUrl = window.location.href;
    const now = Date.now();
    if (
      cachedContext &&
      cachedContextUrl === pageUrl &&
      now - cachedContextAt < CONTEXT_CACHE_TTL_MS
    ) {
      presentForCandidate(target, cachedContext);
      return;
    }

    const initialRect = toInlineRect(target.getBoundingClientRect());
    void sendRuntimeMessage<InlineContextResponse>({
      type: "FME_GET_INLINE_CONTEXT",
      pageUrl,
    }).then((response) => {
      if (seq !== requestSeq) return;
      if (!response || !response.ok || !response.enabled || response.accounts.length === 0) {
        invalidateContextCache();
        if (delegatedToTopSessionId !== null) {
          cancelChildDelegation(true);
        }
        if (mode !== "hidden") {
          hideOverlay();
        }
        return;
      }
      cachedContext = response;
      cachedContextUrl = pageUrl;
      cachedContextAt = Date.now();

      const liveTarget = target.isConnected
        ? target
        : findReplacementEmailInput(target, initialRect, document);
      if (!liveTarget || !liveTarget.isConnected || getDeepActiveElement() !== liveTarget) {
        return;
      }

      presentForCandidate(liveTarget, response);
    });
  }

  function handleFocusIn(event: FocusEvent): void {
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (host && (event.target === host || path.includes(host))) {
      return;
    }

    const rawTarget = (path.length > 0 ? path[0] : event.target) as Element | null;
    if (!isEmailFieldElement(rawTarget)) {
      if (delegatedToTopSessionId !== null) {
        cancelChildDelegation(true);
      }
      if (mode !== "hidden") {
        hideOverlay();
      }
      return;
    }

    handleCandidateFocused(rawTarget);
  }

  function handleInput(event: Event): void {
    if (mode !== "hidden" || delegatedToTopSessionId !== null) return;
    const path = typeof event.composedPath === "function" ? event.composedPath() : [];
    if (host && (event.target === host || path.includes(host))) {
      return;
    }

    const rawTarget = (path.length > 0 ? path[0] : event.target) as Element | null;
    if (!(rawTarget instanceof HTMLInputElement) || rawTarget.value !== "") {
      return;
    }
    if (getDeepActiveElement() !== rawTarget || !isEmailFieldElement(rawTarget)) {
      return;
    }

    clearSuppressedFocus();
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

  function getMenuItems(): HTMLButtonElement[] {
    const menu = overlayEl?.querySelector(".fme-menu");
    if (!menu) return [];
    const buttons = menu.querySelectorAll<HTMLButtonElement>("button:not([disabled])");
    return Array.from(buttons).filter((el) => !el.hidden && !el.closest("[hidden]"));
  }

  function getPopoverFocusableElements(): HTMLElement[] {
    const popover = overlayEl?.querySelector(".fme-popover");
    if (!popover) return [];
    const candidates = popover.querySelectorAll<HTMLElement>(
      'button:not([disabled]), input:not([disabled]), select:not([disabled]), textarea:not([disabled]), a[href], [tabindex]:not([tabindex="-1"])',
    );
    return Array.from(candidates).filter((el) => !el.hidden && !el.closest("[hidden]"));
  }

  function handleKeyDown(event: KeyboardEvent): void {
    if (mode === "hidden") return;

    if (mode === "pill") {
      const menuItems = getMenuItems();
      if (menuItems.length > 0) {
        if (
          event.key === "ArrowDown" &&
          activeInput &&
          getDeepActiveElement() === activeInput
        ) {
          event.preventDefault();
          event.stopPropagation();
          menuItems[0]!.focus();
          return;
        }

        const active = shadowRoot?.activeElement as HTMLButtonElement | null;
        const activeIdx = active ? menuItems.indexOf(active) : -1;
        if (activeIdx >= 0) {
          if (event.key === "ArrowDown") {
            event.preventDefault();
            event.stopPropagation();
            menuItems[(activeIdx + 1) % menuItems.length]!.focus();
            return;
          }
          if (event.key === "ArrowUp") {
            event.preventDefault();
            event.stopPropagation();
            menuItems[(activeIdx - 1 + menuItems.length) % menuItems.length]!.focus();
            return;
          }
          if (event.key === "Home") {
            event.preventDefault();
            event.stopPropagation();
            menuItems[0]!.focus();
            return;
          }
          if (event.key === "End") {
            event.preventDefault();
            event.stopPropagation();
            menuItems[menuItems.length - 1]!.focus();
            return;
          }
        }
      } else if (
        event.key === "ArrowDown" &&
        activeInput &&
        getDeepActiveElement() === activeInput
      ) {
        event.preventDefault();
        event.stopPropagation();
        renderPopover(true);
        return;
      }
    }

    if (mode === "popover" && event.key === "Tab") {
      const focusables = getPopoverFocusableElements();
      if (focusables.length === 0) {
        event.preventDefault();
        event.stopPropagation();
        return;
      }
      const first = focusables[0]!;
      const last = focusables[focusables.length - 1]!;
      const active = shadowRoot?.activeElement as HTMLElement | null;

      if (event.shiftKey) {
        if (!active || active === first || !focusables.includes(active)) {
          event.preventDefault();
          event.stopPropagation();
          last.focus();
        }
      } else {
        if (!active || active === last || !focusables.includes(active)) {
          event.preventDefault();
          event.stopPropagation();
          first.focus();
        }
      }
      return;
    }

    if (event.key !== "Escape") return;
    event.preventDefault();
    event.stopPropagation();

    const focusWasInOverlay = Boolean(shadowRoot?.activeElement);
    const wasPopover = mode === "popover";
    const shouldRefocus = wasPopover || focusWasInOverlay;
    const targetToFocus = activeInput;
    hideOverlay({ notifyChild: true, refocusChild: shouldRefocus });
    if (shouldRefocus && targetToFocus) {
      refocusWithoutReopening(targetToFocus);
    }
  }

  function pruneExpiredPings(now: number): void {
    for (const [key, entry] of pendingPings.entries()) {
      if (now > entry.expiresAt) {
        pendingPings.delete(key);
      }
    }
  }

  function handleFramePingMessage(event: MessageEvent): void {
    if (!isFramePingPayload(event.data)) return;
    const data = event.data;

    if (!isTopFrame) {
      if (data.hops >= MAX_FRAME_HOPS) return;
      const iframe = findIframeByWindow(document, event.source);
      if (!iframe) return;
      const translated = translateRectThroughIframe(
        data.rect,
        data.visible,
        getIframeContentMetrics(iframe),
      );
      try {
        window.parent.postMessage(
          {
            [FRAME_PING_FIELD]: data[FRAME_PING_FIELD],
            rect: translated.rect,
            visible: translated.visible,
            hops: data.hops + 1,
          } satisfies FramePingPayload,
          "*",
        );
      } catch {
        // Ignore postMessage failures.
      }
      return;
    }

    const pingId = data[FRAME_PING_FIELD];
    const pending = pendingPings.get(pingId);
    if (!pending) return;
    pendingPings.delete(pingId);
    const now = Date.now();
    pruneExpiredPings(now);
    if (now > pending.expiresAt) return;

    const iframe = findIframeByWindow(document, event.source);
    if (!iframe) {
      if (pending.kind === "show") {
        relayToChild(pending.sourceFrameId, {
          type: "FME_CHILD_FALLBACK",
          sessionId: pending.sessionId,
        });
      }
      return;
    }

    if (pending.kind === "show") {
      const prevDelegated = delegatedSession;
      if (
        prevDelegated &&
        (prevDelegated.sessionId !== pending.sessionId ||
          prevDelegated.sourceFrameId !== pending.sourceFrameId)
      ) {
        relayToChild(prevDelegated.sourceFrameId, {
          type: "FME_CHILD_CLOSED",
          sessionId: prevDelegated.sessionId,
          refocus: false,
        });
      }
      if (mode !== "hidden") {
        hideOverlay({ notifyChild: false });
      }
      activeInput = null;
      delegatedSession = {
        sessionId: pending.sessionId,
        sourceFrameId: pending.sourceFrameId,
        anchorIframe: iframe,
        rectInAnchorIframe: data.rect,
        lastAnchorTopRect: null,
        inputVisible: data.visible && pending.inputVisible,
        isDirectChild: data.hops === 0,
        suspended: false,
      };
      currentContext = pending.context;
      attachTopDelegatedObservers(iframe);
      renderPill();
      relayToChild(pending.sourceFrameId, {
        type: "FME_CHILD_MOUNTED",
        sessionId: pending.sessionId,
      });
      return;
    }

    if (pending.kind === "reconnect") {
      if (
        !delegatedSession ||
        !delegatedSession.suspended ||
        delegatedSession.sessionId !== pending.sessionId
      ) {
        return;
      }
      if (delegatedSession.anchorIframe.isConnected && delegatedSession.anchorIframe !== iframe) {
        return;
      }
      clearDelegatedRecoveryTimer();
      delegatedSession.suspended = false;
      delegatedSession.sourceFrameId = pending.sourceFrameId;
      delegatedSession.anchorIframe = iframe;
      delegatedSession.rectInAnchorIframe = data.rect;
      delegatedSession.inputVisible = data.visible && pending.inputVisible;
      delegatedSession.isDirectChild = data.hops === 0;
      notifyTopRecoveryState(false);
      attachTopDelegatedObservers(iframe);
      positionOverlay();
      relayToChild(pending.sourceFrameId, {
        type: "FME_CHILD_RECONNECTED",
        sessionId: delegatedSession.sessionId,
        mode: mode === "popover" ? "popover" : "pill",
      });
      return;
    }

    if (
      delegatedSession &&
      delegatedSession.sessionId === pending.sessionId &&
      delegatedSession.sourceFrameId === pending.sourceFrameId
    ) {
      delegatedSession.anchorIframe = iframe;
      delegatedSession.rectInAnchorIframe = data.rect;
      delegatedSession.inputVisible = data.visible;
      delegatedSession.isDirectChild = data.hops === 0;
      attachTopDelegatedObservers(iframe);
      scheduleReposition();
    }
  }

  function handleRuntimeMessage(
    rawMessage: unknown,
    sender: chrome.runtime.MessageSender,
    sendResponse: (response?: InlineRelayResponse) => void,
  ): boolean {
    if (chrome.runtime?.id && sender?.id && sender.id !== chrome.runtime.id) {
      return false;
    }
    if (!rawMessage || typeof rawMessage !== "object") {
      return false;
    }

    if (isTopFrame) {
      const msg = rawMessage as Partial<InlineTopFrameMessage>;
      if (msg.type === "FME_TOP_SHOW_OVERLAY") {
        const now = Date.now();
        pruneExpiredPings(now);
        pendingPings.set(msg.pingId!, {
          kind: "show",
          sessionId: msg.sessionId!,
          sourceFrameId: msg.sourceFrameId!,
          context: msg.context!,
          inputVisible: Boolean(msg.inputVisible),
          expiresAt: now + FRAME_PING_TTL_MS,
        });
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === "FME_TOP_UPDATE_RECT") {
        if (
          !delegatedSession ||
          delegatedSession.sessionId !== msg.sessionId ||
          delegatedSession.sourceFrameId !== msg.sourceFrameId
        ) {
          sendResponse({ ok: false });
          return false;
        }
        if (delegatedSession.isDirectChild && delegatedSession.anchorIframe.isConnected) {
          delegatedSession.rectInAnchorIframe = msg.localRect!;
          delegatedSession.inputVisible = Boolean(msg.inputVisible);
          scheduleReposition();
          sendResponse({ ok: true, needsPing: false });
          return false;
        }
        const now = Date.now();
        pruneExpiredPings(now);
        pendingPings.set(msg.pingId!, {
          kind: "update",
          sessionId: msg.sessionId!,
          sourceFrameId: msg.sourceFrameId!,
          expiresAt: now + FRAME_PING_TTL_MS,
        });
        sendResponse({ ok: true, needsPing: true });
        return false;
      }

      if (msg.type === "FME_TOP_HIDE_OVERLAY") {
        const isMountedSession = Boolean(
          delegatedSession &&
            delegatedSession.sessionId === msg.sessionId &&
            delegatedSession.sourceFrameId === msg.sourceFrameId,
        );
        if (msg.onlyIfUnmounted && isMountedSession) {
          sendResponse({ ok: true, alreadyMounted: true });
          return false;
        }
        for (const [key, entry] of pendingPings.entries()) {
          if (entry.sessionId === msg.sessionId && entry.sourceFrameId === msg.sourceFrameId) {
            pendingPings.delete(key);
          }
        }
        if (isMountedSession) {
          hideOverlay({ notifyChild: false });
        }
        sendResponse({ ok: true, alreadyMounted: false });
        return false;
      }

      if (msg.type === "FME_TOP_SUSPEND_OVERLAY") {
        if (
          delegatedSession &&
          delegatedSession.sessionId === msg.sessionId &&
          delegatedSession.sourceFrameId === msg.sourceFrameId
        ) {
          suspendDelegatedSession();
          sendResponse({ ok: true });
          return false;
        }
        sendResponse({ ok: false });
        return false;
      }

      if (msg.type === "FME_TOP_RECONNECT_OVERLAY") {
        if (!delegatedSession || !delegatedSession.suspended || mode === "hidden") {
          sendResponse({ ok: false });
          return false;
        }
        const now = Date.now();
        pruneExpiredPings(now);
        pendingPings.set(msg.pingId!, {
          kind: "reconnect",
          sessionId: delegatedSession.sessionId,
          sourceFrameId: msg.sourceFrameId!,
          inputVisible: Boolean(msg.inputVisible),
          expiresAt: now + FRAME_PING_TTL_MS,
        });
        sendResponse({ ok: true });
        return false;
      }

      if (msg.type === "FME_TOP_KEY_ACTION") {
        if (
          !delegatedSession ||
          delegatedSession.sessionId !== msg.sessionId ||
          delegatedSession.sourceFrameId !== msg.sourceFrameId
        ) {
          sendResponse({ ok: false });
          return false;
        }
        if (msg.action === "escape") {
          hideOverlay({ notifyChild: false });
          sendResponse({ ok: true });
          return false;
        }
        if (msg.action === "arrowDown" && mode === "pill") {
          const menuItems = getMenuItems();
          if (menuItems.length > 0) {
            menuItems[0]!.focus();
          } else {
            renderPopover(true);
          }
          sendResponse({ ok: true });
          return false;
        }
        sendResponse({ ok: false });
        return false;
      }
      return false;
    }

    // Subframe handlers for commands relayed from the top frame.
    const msg = rawMessage as Partial<InlineChildFrameMessage>;
    if (msg.type === "FME_CHILD_MOUNTED") {
      if (msg.sessionId === delegatedToTopSessionId) {
        delegatedToTopMounted = true;
        clearDelegatedFallbackTimer();
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "FME_CHILD_RECONNECTED") {
      const target =
        pendingReconnectInput && pendingReconnectInput.isConnected
          ? pendingReconnectInput
          : findFirstEmailFieldElement(document);
      pendingReconnectInput = null;
      clearReconnectWait();
      if (target && target.isConnected && msg.sessionId) {
        delegatedToTopSessionId = msg.sessionId;
        delegatedToTopMounted = true;
        activeInput = target;
        recordActiveInputRect(target);
        attachChildDelegationListeners();
        attachInputDomObserver();
        scheduleChildRectSync();
        sendResponse({ ok: true });
        return false;
      }
      sendResponse({ ok: false });
      return false;
    }

    if (msg.type === "FME_CHILD_FALLBACK") {
      if (msg.sessionId === delegatedToTopSessionId) {
        const target = resolveLiveActiveInput() ?? activeInput;
        const ctx = currentContext;
        cancelChildDelegation(false);
        if (target && ctx) {
          fallbackToLocalPill(target, ctx);
        }
      }
      sendResponse({ ok: true });
      return false;
    }

    if (msg.type === "FME_CHILD_FILL") {
      const target = msg.sessionId === delegatedToTopSessionId ? resolveLiveActiveInput() : null;
      if (target && target.isConnected) {
        cancelChildDelegation(false);
        invalidateContextCache();
        setNativeInputValue(target, msg.email!);
        refocusWithoutReopening(target);
        sendResponse({ ok: true });
        return false;
      }
      sendResponse({ ok: false });
      return false;
    }

    if (msg.type === "FME_CHILD_REFOCUS") {
      const target = msg.sessionId === delegatedToTopSessionId ? resolveLiveActiveInput() : null;
      if (target && target.isConnected) {
        refocusWithoutReopening(target);
        sendResponse({ ok: true });
        return false;
      }
      sendResponse({ ok: false });
      return false;
    }

    if (msg.type === "FME_CHILD_CLOSED") {
      if (msg.sessionId === delegatedToTopSessionId) {
        const target = resolveLiveActiveInput() ?? activeInput;
        cancelChildDelegation(false);
        if (msg.refocus && target && target.isConnected) {
          refocusWithoutReopening(target);
        }
      }
      sendResponse({ ok: true });
      return false;
    }

    return false;
  }

  window.addEventListener("message", handleFramePingMessage);
  if (typeof chrome !== "undefined" && typeof chrome.runtime?.onMessage?.addListener === "function") {
    chrome.runtime.onMessage.addListener(handleRuntimeMessage);
  }

  // While hidden, keep only capture-phase `focusin` and fast-short-circuit `input` (for cleared email fields) attached.
  document.addEventListener("focusin", handleFocusIn, true);
  document.addEventListener("input", handleInput, true);

  // If the script was injected into a subframe that just reloaded/replaced a delegated session,
  // reclaim that suspended top-frame overlay before activating normally.
  const activateInitiallyFocused = (): void => {
    const initiallyActive = getDeepActiveElement();
    if (isEmailFieldElement(initiallyActive)) {
      handleCandidateFocused(initiallyActive);
    }
  };

  if (!isTopFrame) {
    void sendRuntimeMessage<InlineRelayResponse>({
      type: "FME_IFRAME_CHECK_RECOVERY",
    }).then((res) => {
      if (delegatedToTopSessionId !== null || mode !== "hidden") {
        return;
      }
      if (res?.ok && res.recoveryPending) {
        const focused = getDeepActiveElement();
        const immediate = isEmailFieldElement(focused)
          ? focused
          : findFirstEmailFieldElement(document);
        if (immediate) {
          attemptChildReconnect(immediate);
          return;
        }
        if (typeof MutationObserver === "function") {
          const targetNode = document.documentElement || document.body;
          if (targetNode) {
            reconnectWaitObserver = new MutationObserver(() => {
              const found = findFirstEmailFieldElement(document);
              if (found) {
                clearReconnectWait();
                attemptChildReconnect(found);
              }
            });
            reconnectWaitObserver.observe(targetNode, { childList: true, subtree: true });
            reconnectWaitTimer = window.setTimeout(() => {
              clearReconnectWait();
            }, IFRAME_RELOAD_RECOVERY_MS);
            return;
          }
        }
      }
      activateInitiallyFocused();
    });
  } else {
    activateInitiallyFocused();
  }
}

installInlineHelper();
