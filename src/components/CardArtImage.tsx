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

export function CardArtImage({
  src,
  fallbackSrc,
  alt,
  className,
  loading,
  draggable = false,
}: CardArtImageProps) {
  const candidates = useMemo(
    () => buildCardImageCandidates(src, fallbackSrc),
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
      onError={() => {
        setIndex((prev) => (prev + 1 < candidates.length ? prev + 1 : prev));
      }}
    />
  );
}
