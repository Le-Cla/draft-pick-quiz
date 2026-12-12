const SCRYFALL_CARD_RE =
  /^https:\/\/cards\.scryfall\.io\/(?:normal|large|small|display|border_crop|png)\/(front|back)\/([0-9a-f])\/([0-9a-f])\/([0-9a-f-]+)\.(?:jpg|png|webp)(?:\?.*)?$/i;

const LANDSCAPES_CARD_RE =
  /^https:\/\/cards\.17landscapes\.com\/(?:display|normal|large|small)\/(front|back)\/([0-9a-f])\/([0-9a-f])\/([0-9a-f-]+)\.(?:webp|jpg|png)(?:\?.*)?$/i;

/**
 * Converts a Scryfall card image URL to 17Lands' Cloudflare-backed mirror
 * (`https://cards.17landscapes.com/display/{face}/{a}/{b}/{id}.webp`), which
 * uses identical Scryfall card IDs and stays resilient during Scryfall CDN outages.
 */
export function to17LandscapesUrl(url: string | undefined): string | null {
  if (!url) return null;
  if (LANDSCAPES_CARD_RE.test(url)) return url;
  const match = url.match(SCRYFALL_CARD_RE);
  if (!match) return null;
  const [, face, a, b, id] = match;
  return `https://cards.17landscapes.com/display/${face.toLowerCase()}/${a.toLowerCase()}/${b.toLowerCase()}/${id.toLowerCase()}.webp`;
}

/**
 * Converts a 17Landscapes URL back to Scryfall's normal JPG URL as a secondary CDN fallback.
 */
export function toScryfallUrl(url: string | undefined): string | null {
  if (!url) return null;
  if (SCRYFALL_CARD_RE.test(url)) return url;
  const match = url.match(LANDSCAPES_CARD_RE);
  if (!match) return null;
  const [, face, a, b, id] = match;
  return `https://cards.scryfall.io/normal/${face.toLowerCase()}/${a.toLowerCase()}/${b.toLowerCase()}/${id.toLowerCase()}.jpg`;
}

/**
 * Builds an ordered, deduplicated dual-CDN candidate list for a card image.
 *
 * Default order (Scryfall primary, 17Landscapes mirror as fallback):
 * 1. Exact printing on Scryfall
 * 2. Exact printing on the 17Landscapes mirror
 * 3. Canonical card art on Scryfall, then on the mirror (if printing differs)
 *
 * When `preferMirror` is true (Scryfall has been failing repeatedly this session),
 * the mirror is tried first so we stop hammering a host that is rejecting us.
 */
export function buildCardImageCandidates(
  primaryUrl: string,
  canonicalFallbackUrl?: string,
  preferMirror = false
): string[] {
  const candidates: string[] = [];
  const pushUnique = (u: string | null | undefined) => {
    if (u && !candidates.includes(u)) {
      candidates.push(u);
    }
  };

  const pushPair = (url: string) => {
    if (preferMirror) {
      pushUnique(to17LandscapesUrl(url));
      pushUnique(toScryfallUrl(url));
    } else {
      pushUnique(toScryfallUrl(url));
      pushUnique(to17LandscapesUrl(url));
    }
    pushUnique(url);
  };

  pushPair(primaryUrl);
  if (canonicalFallbackUrl && canonicalFallbackUrl !== primaryUrl) {
    pushPair(canonicalFallbackUrl);
  }

  return candidates;
}
