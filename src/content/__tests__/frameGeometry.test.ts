import { describe, expect, it } from "vitest";
import {
  isValidInlineRect,
  translateRectThroughIframe,
  type IframeContentMetrics,
} from "../frameGeometry";
import type { InlineRect } from "../../lib/inlineProtocol";

function makeRect(left: number, top: number, width: number, height: number): InlineRect {
  return { left, top, right: left + width, bottom: top + height, width, height };
}

function makeMetrics(overrides: Partial<IframeContentMetrics> = {}): IframeContentMetrics {
  const frameRect = overrides.frameRect ?? makeRect(40, 100, 420, 150);
  return {
    frameRect,
    offsetWidth: frameRect.width,
    offsetHeight: frameRect.height,
    clientWidth: frameRect.width,
    clientHeight: frameRect.height,
    borderLeft: 0,
    borderTop: 0,
    paddingLeft: 0,
    paddingTop: 0,
    paddingRight: 0,
    paddingBottom: 0,
    ...overrides,
  };
}

describe("isValidInlineRect", () => {
  it("accepts rects with finite numeric coordinates", () => {
    expect(isValidInlineRect(makeRect(10, 20, 200, 32))).toBe(true);
    expect(isValidInlineRect(makeRect(-5, 0, 0, 0))).toBe(true);
  });

  it("rejects malformed or non-finite values", () => {
    expect(isValidInlineRect(null)).toBe(false);
    expect(isValidInlineRect({})).toBe(false);
    expect(isValidInlineRect({ ...makeRect(0, 0, 10, 10), left: Number.NaN })).toBe(false);
    expect(isValidInlineRect({ ...makeRect(0, 0, 10, 10), bottom: Number.POSITIVE_INFINITY })).toBe(
      false,
    );
  });
});

describe("translateRectThroughIframe", () => {
  it("offsets child rect by iframe position, border, and padding", () => {
    const metrics = makeMetrics({
      frameRect: makeRect(40, 100, 432, 162),
      offsetWidth: 432,
      offsetHeight: 162,
      clientWidth: 428,
      clientHeight: 158,
      borderLeft: 2,
      borderTop: 3,
      paddingLeft: 4,
      paddingTop: 5,
      paddingRight: 4,
      paddingBottom: 5,
    });

    const result = translateRectThroughIframe(makeRect(12, 10, 200, 32), true, metrics);
    expect(result.visible).toBe(true);
    expect(result.rect).toEqual(makeRect(58, 118, 200, 32));
  });

  it("accounts for CSS transform scaling on the iframe", () => {
    const metrics = makeMetrics({
      frameRect: makeRect(100, 200, 200, 100),
      offsetWidth: 400,
      offsetHeight: 200,
      clientWidth: 396,
      clientHeight: 196,
      borderLeft: 2,
      borderTop: 2,
    });

    const result = translateRectThroughIframe(makeRect(20, 40, 100, 30), true, metrics);
    expect(result.visible).toBe(true);
    expect(result.rect).toEqual(makeRect(111, 221, 50, 15));
  });

  it("marks child rect invisible when scrolled outside the iframe content box", () => {
    const metrics = makeMetrics({
      frameRect: makeRect(40, 100, 420, 150),
    });

    expect(translateRectThroughIframe(makeRect(12, 160, 200, 32), true, metrics).visible).toBe(
      false,
    );
    expect(translateRectThroughIframe(makeRect(12, -40, 200, 32), true, metrics).visible).toBe(
      false,
    );
    expect(translateRectThroughIframe(makeRect(12, 10, 200, 32), false, metrics).visible).toBe(
      false,
    );
  });

  it("marks child rect invisible when the iframe itself is collapsed", () => {
    const metrics = makeMetrics({
      frameRect: makeRect(40, 100, 0, 0),
      offsetWidth: 0,
      offsetHeight: 0,
      clientWidth: 0,
      clientHeight: 0,
    });
    expect(translateRectThroughIframe(makeRect(12, 10, 200, 32), true, metrics).visible).toBe(
      false,
    );
  });

  it("composes across nested iframes accurately", () => {
    const leafInMid = translateRectThroughIframe(
      makeRect(12, 12, 200, 32),
      true,
      makeMetrics({ frameRect: makeRect(16, 16, 424, 154), borderLeft: 2, borderTop: 2 }),
    );
    const leafInTop = translateRectThroughIframe(
      leafInMid.rect,
      leafInMid.visible,
      makeMetrics({ frameRect: makeRect(40, 80, 466, 196), borderLeft: 3, borderTop: 3 }),
    );
    expect(leafInTop.visible).toBe(true);
    expect(leafInTop.rect).toEqual(makeRect(73, 113, 200, 32));
  });
});
