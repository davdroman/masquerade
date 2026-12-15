import { memo, useEffect, useState } from "react";
import {
  getCachedLocalFavicon,
  getDuckDuckGoFaviconUrl,
  getMonogramBadge,
  lookupLocalCachedFavicon,
} from "../../lib/favicon";
import { t } from "../../lib/i18n";

interface SiteIconProps {
  domain: string | null;
  fallbackLabel: string;
  remoteFallbackEnabled: boolean;
  inferred?: boolean;
  size?: "sm" | "md";
}

export const SiteIcon = memo(function SiteIcon({
  domain,
  fallbackLabel,
  remoteFallbackEnabled,
  inferred = false,
  size = "sm",
}: SiteIconProps) {
  const normalizedDomain = domain ? domain.toLowerCase() : null;
  const initialCached = normalizedDomain ? getCachedLocalFavicon(normalizedDomain) : null;

  const [localUrl, setLocalUrl] = useState<string | null>(() =>
    initialCached === undefined ? null : initialCached,
  );
  const [localChecked, setLocalChecked] = useState<boolean>(() =>
    normalizedDomain === null ? true : initialCached !== undefined,
  );
  const [remoteFailed, setRemoteFailed] = useState(false);

  useEffect(() => {
    setRemoteFailed(false);

    if (!normalizedDomain) {
      setLocalUrl(null);
      setLocalChecked(true);
      return;
    }

    const cached = getCachedLocalFavicon(normalizedDomain);
    if (cached !== undefined) {
      setLocalUrl(cached);
      setLocalChecked(true);
      return;
    }

    let cancelled = false;
    setLocalUrl(null);
    setLocalChecked(false);

    void lookupLocalCachedFavicon(normalizedDomain, 32).then((url) => {
      if (cancelled) return;
      setLocalUrl(url);
      setLocalChecked(true);
    });

    return () => {
      cancelled = true;
    };
  }, [normalizedDomain]);

  const title = domain
    ? inferred
      ? t("domainInferredLabel", [domain])
      : domain
    : fallbackLabel || t("maskedEmailFallback");

  const sizeClass = size === "md" ? " site-icon-md" : "";
  const imgDim = size === "md" ? 20 : 16;

  if (localUrl) {
    return (
      <span className={`site-icon${sizeClass}`} title={title}>
        <img
          src={localUrl}
          alt=""
          width={imgDim}
          height={imgDim}
          onError={() => setLocalUrl(null)}
        />
      </span>
    );
  }

  if (domain && localChecked && remoteFallbackEnabled && !remoteFailed) {
    return (
      <span className={`site-icon${sizeClass}`} title={title}>
        <img
          src={getDuckDuckGoFaviconUrl(domain)}
          alt=""
          width={imgDim}
          height={imgDim}
          loading="lazy"
          referrerPolicy="no-referrer"
          onError={() => setRemoteFailed(true)}
        />
      </span>
    );
  }

  const badge = getMonogramBadge(domain || fallbackLabel || "@");
  return (
    <span
      className={`site-icon site-icon-monogram${sizeClass}`}
      data-tone={badge.tone}
      title={title}
      aria-hidden="true"
    >
      {badge.letter}
    </span>
  );
});
