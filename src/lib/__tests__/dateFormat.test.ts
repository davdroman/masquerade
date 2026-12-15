import { describe, expect, it } from "vitest";
import { formatRelativeLastMessage } from "../dateFormat";

function localIso(year: number, month: number, day: number, hour = 12, minute = 0): string {
  return new Date(year, month - 1, day, hour, minute, 0, 0).toISOString();
}

describe("formatRelativeLastMessage", () => {
  const now = new Date(2026, 11, 15, 14, 30, 0, 0); // Dec 15, 2026 14:30 local

  it("formats today and future same-day/later dates as today", () => {
    expect(formatRelativeLastMessage(localIso(2026, 12, 15, 0, 5), now, "en")).toBe(
      "Last message today",
    );
    expect(formatRelativeLastMessage(localIso(2026, 12, 15, 23, 55), now, "en")).toBe(
      "Last message today",
    );
    expect(formatRelativeLastMessage(localIso(2026, 12, 16, 10, 0), now, "en")).toBe(
      "Last message today",
    );
  });

  it("formats yesterday based on local calendar day even across midnight boundaries", () => {
    // 23:55 yesterday is <24h before 14:30 today, still yesterday by local calendar day.
    expect(formatRelativeLastMessage(localIso(2026, 12, 14, 23, 55), now, "en")).toBe(
      "Last message yesterday",
    );
    expect(formatRelativeLastMessage(localIso(2026, 12, 14, 0, 10), now, "en")).toBe(
      "Last message yesterday",
    );
  });

  it("formats 2 to 27 days in days", () => {
    expect(formatRelativeLastMessage(localIso(2026, 12, 13), now, "en")).toBe(
      "Last message 2 days ago",
    );
    expect(formatRelativeLastMessage(localIso(2026, 12, 10), now, "en")).toBe(
      "Last message 5 days ago",
    );
    expect(formatRelativeLastMessage(localIso(2026, 11, 18), now, "en")).toBe(
      "Last message 27 days ago",
    );
  });

  it("formats 28 to 59 days in weeks", () => {
    // 28 days -> 4 weeks
    expect(formatRelativeLastMessage(localIso(2026, 11, 17), now, "en")).toBe(
      "Last message 4 weeks ago",
    );
    // 42 days -> 6 weeks
    expect(formatRelativeLastMessage(localIso(2026, 11, 3), now, "en")).toBe(
      "Last message 6 weeks ago",
    );
    // 59 days -> 8 weeks
    expect(formatRelativeLastMessage(localIso(2026, 10, 17), now, "en")).toBe(
      "Last message 8 weeks ago",
    );
  });

  it("formats 60 to 364 days in months", () => {
    // 60 days -> 2 months
    expect(formatRelativeLastMessage(localIso(2026, 10, 16), now, "en")).toBe(
      "Last message 2 months ago",
    );
    // ~9 months
    expect(formatRelativeLastMessage(localIso(2026, 3, 15), now, "en")).toBe(
      "Last message 9 months ago",
    );
    // 364 days -> 12 months
    expect(formatRelativeLastMessage(localIso(2025, 12, 16), now, "en")).toBe(
      "Last message 12 months ago",
    );
  });

  it("formats 365+ days in years", () => {
    // 365 days -> last year (Intl.RelativeTimeFormat numeric: "auto")
    expect(formatRelativeLastMessage(localIso(2025, 12, 15), now, "en")).toBe(
      "Last message last year",
    );
    // ~2 years
    expect(formatRelativeLastMessage(localIso(2024, 12, 10), now, "en")).toBe(
      "Last message 2 years ago",
    );
  });

  it("returns empty string for empty or invalid dates", () => {
    expect(formatRelativeLastMessage("", now, "en")).toBe("");
    expect(formatRelativeLastMessage("not-a-date", now, "en")).toBe("");
    expect(formatRelativeLastMessage(localIso(2026, 12, 10), new Date("invalid"), "en")).toBe("");
  });
});
