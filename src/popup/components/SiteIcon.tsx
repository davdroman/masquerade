import { useEffect, useState } from "react";
import {
  getDuckDuckGoFaviconUrl,
  getMonogramBadge,
  lookupLocalCachedFavicon,
} from "../../lib/favicon";

interface SiteIconProps {
  domain: string | null;
  fallbackLabel: string;
  remoteFallbackEnabled: boolean;
  inferred?: boolean;
  size?: "sm" | "md";
}

export function SiteIcon({
  domain,
  fallbackLabel,
  remoteFallbackEnabled,
  inferred = false,
  size = "sm",
}: SiteIconProps) {
  const [localUrl, setLocalUrl] = useState<string | null>(null);
  const [localChecked, setLocalChecked] = useState(false);
  const [remoteFailed, setRemoteFailed] = useState(false);

  useEffect(() => {
    let cancelled = false;
    setLocalUrl(null);
    setLocalChecked(false);
    setRemoteFailed(false);

    if (!domain) {
      setLocalChecked(true);
      return;
    }

    void lookupLocalCachedFavicon(domain, 32).then((url) => {
      if (cancelled) return;
      setLocalUrl(url);
      setLocalChecked(true);
    });

    return () => {
      cancelled = true;
    };
  }, [domain]);

  const title = domain
    ? inferred
      ? `${domain} (inferred from description)`
      : domain
    : fallbackLabel || "Masked email";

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
      className={`site-icon monogram${sizeClass}`}
      title={title}
      style={{ backgroundColor: badge.bg, color: badge.fg }}
      aria-hidden="true"
    >
      {badge.letter}
    </span>
  );
}
