"use client";

import React, { useEffect, useMemo, useState } from "react";
import { buildCardImageCandidates } from "@/lib/cardImages";

export interface CardArtImageProps {
  src: string;
  fallbackSrc?: string;
  alt: string;
  className?: string;
  loading?: "eager" | "lazy";
  draggable?: boolean;
}

/**
 * Session-wide circuit breaker: Scryfall is always tried first, but after a few
 * consecutive Scryfall failures we try the 17Landscapes mirror first for the rest
 * of the session so a blocked/outaged Scryfall CDN isn't hit with a request per card.
 * Any successful Scryfall load resets it.
 */
const SCRYFALL_HOST = "cards.scryfall.io";
const BREAKER_THRESHOLD = 3;
let scryfallFailStreak = 0;

function isScryfallUrl(url: string | undefined): boolean {
  return Boolean(url && url.includes(SCRYFALL_HOST));
}

export function CardArtImage({
  src,
  fallbackSrc,
  alt,
  className,
  loading,
  draggable = false,
}: CardArtImageProps) {
  const candidates = useMemo(
    () =>
      buildCardImageCandidates(
        src,
        fallbackSrc,
        scryfallFailStreak >= BREAKER_THRESHOLD
      ),
    [src, fallbackSrc]
  );
  const [index, setIndex] = useState(0);

  useEffect(() => {
    setIndex(0);
  }, [src, fallbackSrc]);

  const activeSrc = candidates[index] ?? src;

  return (
    <img
      src={activeSrc}
      alt={alt}
      className={className}
      loading={loading}
      draggable={draggable}
      referrerPolicy="no-referrer"
      onLoad={() => {
        if (isScryfallUrl(activeSrc)) scryfallFailStreak = 0;
      }}
      onError={() => {
        if (isScryfallUrl(activeSrc)) scryfallFailStreak += 1;
        setIndex((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
      }}
    />
  );
}
