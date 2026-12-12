import type { Catalog, SetDataset } from "./types";

/**
 * Resolves the base URL for static data JSON files:
 * - On Vercel with GitHub Pages configured: NEXT_PUBLIC_DATA_BASE_URL (e.g. https://user.github.io/repo/data)
 * - Locally or self-contained: /data (served from public/data/)
 */
export function getDataBaseUrl(): string {
  const envUrl = (process.env.NEXT_PUBLIC_DATA_BASE_URL || "").trim();
  if (envUrl) {
    return envUrl.replace(/\/+$/, "");
  }
  return "/data";
}

export async function fetchCatalog(cacheBust = false): Promise<Catalog | null> {
  const base = getDataBaseUrl();
  const suffix = cacheBust ? `?t=${Date.now()}` : "";
  try {
    const res = await fetch(`${base}/catalog.json${suffix}`, {
      cache: cacheBust ? "no-store" : "default",
    });
    if (res.ok) {
      return (await res.json()) as Catalog;
    }
  } catch {
    // Fall back to local /data if external GitHub Pages URL failed
  }

  if (base !== "/data") {
    try {
      const localRes = await fetch(`/data/catalog.json${suffix}`, {
        cache: "no-store",
      });
      if (localRes.ok) {
        return (await localRes.json()) as Catalog;
      }
    } catch {
      return null;
    }
  }

  return null;
}

export async function fetchSetDataset(
  code: string,
  version?: string | null
): Promise<SetDataset | null> {
  const upper = code.toUpperCase();
  const base = getDataBaseUrl();
  const suffix = version ? `?v=${encodeURIComponent(version)}` : "";
  try {
    const res = await fetch(
      `${base}/sets/${encodeURIComponent(upper)}.json${suffix}`,
      {
        cache: "default",
      }
    );
    if (res.ok) {
      return (await res.json()) as SetDataset;
    }
  } catch {
    // Fallback below
  }

  if (base !== "/data") {
    try {
      const localRes = await fetch(
        `/data/sets/${encodeURIComponent(upper)}.json${suffix}`,
        { cache: "no-store" }
      );
      if (localRes.ok) {
        return (await localRes.json()) as SetDataset;
      }
    } catch {
      return null;
    }
  }

  return null;
}
