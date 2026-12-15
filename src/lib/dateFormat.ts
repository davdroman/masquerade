import { getUiLanguage, t } from "./i18n";

const MS_PER_DAY = 86_400_000;
const rtfCache = new Map<string, Intl.RelativeTimeFormat>();

function getRelativeTimeFormat(locale?: string): Intl.RelativeTimeFormat {
  const rawLocale = (locale || getUiLanguage()).replace(/_/g, "-");
  const cached = rtfCache.get(rawLocale);
  if (cached) {
    return cached;
  }

  let formatter: Intl.RelativeTimeFormat;
  try {
    formatter = new Intl.RelativeTimeFormat(rawLocale, { numeric: "auto" });
  } catch {
    formatter = new Intl.RelativeTimeFormat("en", { numeric: "auto" });
  }

  rtfCache.set(rawLocale, formatter);
  return formatter;
}

/**
 * Formats a `lastMessageAt` ISO timestamp in Fastmail's relative style
 * (e.g. "Last message today", "Last message 5 days ago", "Last message 6 weeks ago",
 * "Last message 9 months ago", "Last message 2 years ago") based on local calendar days.
 * Returns `""` for empty or invalid timestamps.
 */
export function formatRelativeLastMessage(
  isoDate: string,
  now: Date = new Date(),
  locale?: string,
): string {
  if (!isoDate) return "";
  const date = new Date(isoDate);
  if (Number.isNaN(date.getTime()) || Number.isNaN(now.getTime())) {
    return "";
  }

  const refDayUtc = Date.UTC(now.getFullYear(), now.getMonth(), now.getDate());
  const dateDayUtc = Date.UTC(date.getFullYear(), date.getMonth(), date.getDate());
  const days = Math.round((refDayUtc - dateDayUtc) / MS_PER_DAY);

  const rtf = getRelativeTimeFormat(locale);
  let relative: string;

  if (days <= 0) {
    relative = rtf.format(0, "day");
  } else if (days === 1) {
    relative = rtf.format(-1, "day");
  } else if (days <= 27) {
    relative = rtf.format(-days, "day");
  } else if (days <= 59) {
    relative = rtf.format(-Math.round(days / 7), "week");
  } else if (days <= 364) {
    relative = rtf.format(-Math.max(2, Math.round(days / 30.4375)), "month");
  } else {
    relative = rtf.format(-Math.max(1, Math.floor(days / 365.25)), "year");
  }

  return t("lastMessageRelative", [relative]);
}
