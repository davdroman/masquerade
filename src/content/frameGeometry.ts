import type { InlineRect } from "../lib/inlineProtocol";

export interface IframeContentMetrics {
  frameRect: InlineRect;
  offsetWidth: number;
  offsetHeight: number;
  clientWidth: number;
  clientHeight: number;
  borderLeft: number;
  borderTop: number;
  paddingLeft: number;
  paddingTop: number;
  paddingRight: number;
  paddingBottom: number;
}

export interface TranslatedRectResult {
  rect: InlineRect;
  visible: boolean;
}

export function isValidInlineRect(value: unknown): value is InlineRect {
  if (!value || typeof value !== "object") return false;
  const r = value as Record<string, unknown>;
  return (
    typeof r.left === "number" &&
    Number.isFinite(r.left) &&
    typeof r.top === "number" &&
    Number.isFinite(r.top) &&
    typeof r.right === "number" &&
    Number.isFinite(r.right) &&
    typeof r.bottom === "number" &&
    Number.isFinite(r.bottom) &&
    typeof r.width === "number" &&
    Number.isFinite(r.width) &&
    typeof r.height === "number" &&
    Number.isFinite(r.height)
  );
}

export function toInlineRect(rect: DOMRect | DOMRectReadOnly): InlineRect {
  return {
    left: rect.left,
    top: rect.top,
    right: rect.right,
    bottom: rect.bottom,
    width: rect.width,
    height: rect.height,
  };
}

/**
 * Translates a rect measured inside an iframe's viewport into the parent frame's
 * viewport coordinates, accounting for iframe borders, padding, CSS scaling, and
 * clipping against the iframe's content box.
 */
export function translateRectThroughIframe(
  childRect: InlineRect,
  childVisible: boolean,
  metrics: IframeContentMetrics,
): TranslatedRectResult {
  const {
    frameRect,
    offsetWidth,
    offsetHeight,
    clientWidth,
    clientHeight,
    borderLeft,
    borderTop,
    paddingLeft,
    paddingTop,
    paddingRight,
    paddingBottom,
  } = metrics;

  const scaleX = offsetWidth > 0 ? frameRect.width / offsetWidth : 1;
  const scaleY = offsetHeight > 0 ? frameRect.height / offsetHeight : 1;

  const contentLeft = frameRect.left + (borderLeft + paddingLeft) * scaleX;
  const contentTop = frameRect.top + (borderTop + paddingTop) * scaleY;
  const contentWidth = Math.max(0, clientWidth - paddingLeft - paddingRight) * scaleX;
  const contentHeight = Math.max(0, clientHeight - paddingTop - paddingBottom) * scaleY;
  const contentRight = contentLeft + contentWidth;
  const contentBottom = contentTop + contentHeight;

  const left = contentLeft + childRect.left * scaleX;
  const top = contentTop + childRect.top * scaleY;
  const right = contentLeft + childRect.right * scaleX;
  const bottom = contentTop + childRect.bottom * scaleY;

  const isFrameCollapsed =
    frameRect.width <= 0 || frameRect.height <= 0 || contentWidth <= 0 || contentHeight <= 0;
  const isClippedOut =
    right <= contentLeft || left >= contentRight || bottom <= contentTop || top >= contentBottom;

  return {
    rect: {
      left,
      top,
      right,
      bottom,
      width: Math.max(0, right - left),
      height: Math.max(0, bottom - top),
    },
    visible: childVisible && !isFrameCollapsed && !isClippedOut,
  };
}

export function getIframeContentMetrics(iframe: HTMLIFrameElement): IframeContentMetrics {
  const frameRect = toInlineRect(iframe.getBoundingClientRect());
  const style = window.getComputedStyle(iframe);
  const parsePx = (value: string): number => {
    const parsed = Number.parseFloat(value);
    return Number.isFinite(parsed) ? parsed : 0;
  };

  return {
    frameRect,
    offsetWidth: iframe.offsetWidth,
    offsetHeight: iframe.offsetHeight,
    clientWidth: iframe.clientWidth,
    clientHeight: iframe.clientHeight,
    borderLeft: parsePx(style.borderLeftWidth),
    borderTop: parsePx(style.borderTopWidth),
    paddingLeft: parsePx(style.paddingLeft),
    paddingTop: parsePx(style.paddingTop),
    paddingRight: parsePx(style.paddingRight),
    paddingBottom: parsePx(style.paddingBottom),
  };
}

/**
 * Finds the <iframe> element whose contentWindow matches `targetWindow`,
 * checking light DOM first and falling back to open shadow roots.
 */
export function findIframeByWindow(
  rootDoc: Document,
  targetWindow: MessageEventSource | null,
): HTMLIFrameElement | null {
  if (!targetWindow) return null;

  const visitRoot = (root: Document | ShadowRoot): HTMLIFrameElement | null => {
    const iframes = root.querySelectorAll("iframe");
    for (const iframe of iframes) {
      if (iframe.contentWindow === targetWindow) {
        return iframe;
      }
    }
    const all = root.querySelectorAll("*");
    for (const el of all) {
      if (el.shadowRoot) {
        const found = visitRoot(el.shadowRoot);
        if (found) return found;
      }
    }
    return null;
  };

  return visitRoot(rootDoc);
}
