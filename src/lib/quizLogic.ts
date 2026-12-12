import { generateBoosterPack } from "./booster";
import type {
  CanonicalCard,
  CardRating,
  DraftFormat,
  ManaColor,
  PackCard,
  QuizMetric,
  SetDataset,
} from "./types";

export const GIH_GRACE_MARGIN = 0.01; // 1.0 percentage point
export const ALSA_GRACE_MARGIN = 0.5; // 0.5 ALSA
export const SMART_GIH_WINDOW = 0.05; // 5.0 percentage points
export const SMART_ALSA_WINDOW = 2.0; // 2.0 ALSA
const EPS = 1e-9;

export function getRatingsMap(
  dataset: SetDataset,
  format: DraftFormat
): Record<string, CardRating> {
  return dataset.ratings[format] || {};
}

export function getMetricValue(
  rating: CardRating | undefined,
  metric: QuizMetric
): number | null {
  if (!rating) return null;
  const val = metric === "gihWr" ? rating.gihWr : rating.alsa;
  return typeof val === "number" && Number.isFinite(val) ? val : null;
}

export function formatMetric(value: number | null, metric: QuizMetric): string {
  if (value === null || !Number.isFinite(value)) return "—";
  if (metric === "gihWr") {
    return `${(value * 100).toFixed(1)}%`;
  }
  return value.toFixed(2);
}

/**
 * Returns true if valueA is better than valueB for the metric:
 * - GIH WR: higher is better
 * - ALSA: lower is better (drafted earlier)
 */
export function isStrictlyBetter(
  valueA: number,
  valueB: number,
  metric: QuizMetric
): boolean {
  return metric === "gihWr" ? valueA > valueB + EPS : valueA < valueB - EPS;
}

export function isWithinGraceMargin(
  valueA: number,
  valueB: number,
  metric: QuizMetric
): boolean {
  const diff = Math.abs(valueA - valueB);
  const limit = metric === "gihWr" ? GIH_GRACE_MARGIN : ALSA_GRACE_MARGIN;
  return diff <= limit + EPS;
}

/**
 * Returns all pack-eligible non-basic cards in the set that have a valid
 * non-null 17Lands value for the active format & metric.
 */
export function getEligibleHigherLowerPool(
  dataset: SetDataset,
  format: DraftFormat,
  metric: QuizMetric
): Array<{ card: CanonicalCard; rating: CardRating; value: number }> {
  const ratings = getRatingsMap(dataset, format);
  const pool: Array<{ card: CanonicalCard; rating: CardRating; value: number }> = [];

  for (const card of Object.values(dataset.cards)) {
    if (!card.inPacks || card.isBasicLand) continue;
    const rating = ratings[card.key];
    const value = getMetricValue(rating, metric);
    if (rating && value !== null) {
      pool.push({ card, rating, value });
    }
  }

  return pool;
}

export interface HigherLowerPair {
  left: { card: CanonicalCard; rating: CardRating; value: number };
  right: { card: CanonicalCard; rating: CardRating; value: number };
}

/**
 * Draws a fresh pair of two completely random pack-eligible cards.
 * When smartMode is enabled, constrains the pair to within 5% GIH WR or 2.0 ALSA.
 */
export function drawHigherLowerPair(
  dataset: SetDataset,
  format: DraftFormat,
  metric: QuizMetric,
  smartMode: boolean,
  previousPairKeys?: [string, string] | null
): HigherLowerPair | null {
  const pool = getEligibleHigherLowerPool(dataset, format, metric);
  if (pool.length < 2) return null;

  const isSameAsPrev = (aKey: string, bKey: string) => {
    if (!previousPairKeys) return false;
    return (
      (aKey === previousPairKeys[0] && bKey === previousPairKeys[1]) ||
      (aKey === previousPairKeys[1] && bKey === previousPairKeys[0])
    );
  };

  if (!smartMode) {
    for (let attempt = 0; attempt < 25; attempt++) {
      const i = Math.floor(Math.random() * pool.length);
      let j = Math.floor(Math.random() * (pool.length - 1));
      if (j >= i) j++;
      if (!isSameAsPrev(pool[i].card.key, pool[j].card.key) || pool.length <= 2) {
        return { left: pool[i], right: pool[j] };
      }
    }
    return { left: pool[0], right: pool[1] };
  }

  // Smart mode: within 5% GIH WR (0.05) or 2.0 ALSA
  const maxDiff = metric === "gihWr" ? SMART_GIH_WINDOW : SMART_ALSA_WINDOW;

  for (let attempt = 0; attempt < 60; attempt++) {
    const first = pool[Math.floor(Math.random() * pool.length)];
    const partners = pool.filter(
      (candidate) =>
        candidate.card.key !== first.card.key &&
        Math.abs(candidate.value - first.value) <= maxDiff + EPS &&
        !isSameAsPrev(first.card.key, candidate.card.key)
    );
    if (partners.length > 0) {
      const second = partners[Math.floor(Math.random() * partners.length)];
      return Math.random() < 0.5
        ? { left: first, right: second }
        : { left: second, right: first };
    }
  }

  // Fallback if dataset is tiny and has no pair within the smart window
  const sorted = [...pool].sort((a, b) => a.value - b.value);
  let bestPair: HigherLowerPair = { left: sorted[0], right: sorted[1] };
  let minGap = Infinity;
  for (let i = 0; i < sorted.length - 1; i++) {
    const gap = Math.abs(sorted[i + 1].value - sorted[i].value);
    if (gap < minGap) {
      minGap = gap;
      bestPair = { left: sorted[i], right: sorted[i + 1] };
    }
  }
  return bestPair;
}

export interface HigherLowerResult {
  pickedSide: "left" | "right";
  winnerSide: "left" | "right" | "tie";
  correct: boolean;
  withinMargin: boolean;
  delta: number;
}

export function gradeHigherLower(
  pair: HigherLowerPair,
  pickedSide: "left" | "right",
  metric: QuizMetric
): HigherLowerResult {
  const leftVal = pair.left.value;
  const rightVal = pair.right.value;
  const delta = Math.abs(leftVal - rightVal);
  const withinMargin = isWithinGraceMargin(leftVal, rightVal, metric);

  let winnerSide: "left" | "right" | "tie" = "tie";
  if (isStrictlyBetter(leftVal, rightVal, metric)) {
    winnerSide = "left";
  } else if (isStrictlyBetter(rightVal, leftVal, metric)) {
    winnerSide = "right";
  }

  const strictlyCorrect = winnerSide === "tie" || pickedSide === winnerSide;
  const correct = strictlyCorrect || withinMargin;

  return {
    pickedSide,
    winnerSide,
    correct,
    withinMargin: withinMargin && !strictlyCorrect,
    delta,
  };
}

// ============================================================================
// 8-SEAT DRAFT POD SIMULATOR
// ============================================================================

export const POD_SIZE = 8;

export interface PodPack {
  originSeat: number;
  initialSize: number;
  cards: PackCard[];
}

export interface DraftPodState {
  packNumber: number; // 1, 2, or 3
  pickNumber: number; // 1 .. initialSize
  passDirection: "left" | "right";
  /** packs[seat] is the pack currently held by that seat (Seat 0 = User) */
  packs: PodPack[];
  draftedPool: PackCard[];
  packComplete: boolean;
}

export function createDraftPod(
  dataset: SetDataset,
  packNumber = 1,
  existingPool: PackCard[] = []
): DraftPodState {
  const packs: PodPack[] = [];
  for (let seat = 0; seat < POD_SIZE; seat++) {
    const cards = generateBoosterPack(dataset, `p${packNumber}s${seat}`);
    packs.push({
      originSeat: seat,
      initialSize: cards.length,
      cards,
    });
  }

  return {
    packNumber,
    pickNumber: 1,
    passDirection: packNumber % 2 === 1 ? "left" : "right",
    packs,
    draftedPool: existingPool,
    packComplete: packs[0]?.cards.length === 0,
  };
}

const RARITY_TIEBREAK: Record<string, number> = {
  mythic: 0,
  rare: 1,
  special: 1,
  uncommon: 2,
  common: 3,
};

/**
 * Bot pick rule: ALWAYS removes the card with the lowest ALSA (avg_seen) in the pack.
 * Cards with insufficient data (alsa === null) are skipped until no rated cards remain.
 */
export function selectBotPickIndex(
  pack: PackCard[],
  ratings: Record<string, CardRating>
): number {
  if (pack.length === 0) return -1;

  let bestIdx = -1;
  let bestAlsa = Infinity;
  let bestGih = -Infinity;

  for (let i = 0; i < pack.length; i++) {
    const card = pack[i];
    const rating = ratings[card.cardKey];
    const alsa = rating?.alsa ?? null;
    if (alsa !== null && Number.isFinite(alsa)) {
      const gih = rating?.gihWr ?? -1;
      if (alsa < bestAlsa - EPS || (Math.abs(alsa - bestAlsa) <= EPS && gih > bestGih)) {
        bestAlsa = alsa;
        bestGih = gih;
        bestIdx = i;
      }
    }
  }

  if (bestIdx !== -1) return bestIdx;

  // All remaining cards have null ALSA (e.g. basic land or low-n cards only):
  // prefer non-basic cards, then higher rarity
  let fallbackIdx = 0;
  for (let i = 1; i < pack.length; i++) {
    const a = pack[i];
    const b = pack[fallbackIdx];
    if (a.isBasicLand !== b.isBasicLand) {
      if (!a.isBasicLand) fallbackIdx = i;
      continue;
    }
    const ra = RARITY_TIEBREAK[a.rarity] ?? 3;
    const rb = RARITY_TIEBREAK[b.rarity] ?? 3;
    if (ra < rb) fallbackIdx = i;
  }
  return fallbackIdx;
}

/**
 * Returns true when a card is playable in the user's selected color identity.
 * - Empty selectedColors = open / any colors (all cards match).
 * - Colorless cards (empty colorIdentity) match every color identity.
 * - Colored cards / dual lands match iff every color in their colorIdentity is selected.
 */
export function matchesColorIdentity(
  card: PackCard,
  selectedColors: ManaColor[]
): boolean {
  if (selectedColors.length === 0) return true;
  const allowed = new Set<string>(selectedColors);
  const identity =
    card.colorIdentity && card.colorIdentity.length > 0
      ? card.colorIdentity
      : card.colors || [];
  return identity.every((c) => allowed.has(c));
}

export interface DraftPickEvaluation {
  pickedCard: PackCard;
  pickedValue: number | null;
  /** Best rated card for the user's selected color identity (or overall if no filter / no in-color cards) */
  bestCard: PackCard | null;
  bestValue: number | null;
  /** All instanceIds in the pack that tie for strict #1 for your selected color identity */
  bestInstanceIds: Set<string>;
  /** All instanceIds within the 1% WR / 0.5 ALSA grace margin of your color identity's #1 */
  marginInstanceIds: Set<string>;
  /** Best rated card across the ENTIRE pack regardless of selected color identity */
  overallBestCard: PackCard | null;
  overallBestValue: number | null;
  overallBestInstanceIds: Set<string>;
  /** True when user has a color identity active and at least one rated card in the pack fits it */
  colorFiltered: boolean;
  /** True when user picked a card outside their active color identity */
  offColor: boolean;
  /** True when user had colors selected, but 0 rated cards in this pack fit them (graded overall) */
  noCardsInColors: boolean;
  correct: boolean;
  withinMargin: boolean;
  unratedPack: boolean;
  /** True when the user picked a card with Not Enough Data ("Pick Anyway") — right/wrong ignored */
  pickedUnrated: boolean;
  delta: number | null;
}

export function evaluateDraftPick(
  pack: PackCard[],
  pickedInstanceId: string,
  ratings: Record<string, CardRating>,
  metric: QuizMetric,
  selectedColors: ManaColor[] = []
): DraftPickEvaluation {
  const pickedCard = pack.find((c) => c.instanceId === pickedInstanceId) || pack[0];
  const pickedValue = getMetricValue(ratings[pickedCard.cardKey], metric);

  const ratedEntries: Array<{ card: PackCard; value: number }> = [];
  for (const card of pack) {
    const val = getMetricValue(ratings[card.cardKey], metric);
    if (val !== null) {
      ratedEntries.push({ card, value: val });
    }
  }

  if (ratedEntries.length === 0) {
    return {
      pickedCard,
      pickedValue: null,
      bestCard: null,
      bestValue: null,
      bestInstanceIds: new Set(),
      marginInstanceIds: new Set(),
      overallBestCard: null,
      overallBestValue: null,
      overallBestInstanceIds: new Set(),
      colorFiltered: false,
      offColor: false,
      noCardsInColors: false,
      correct: true,
      withinMargin: false,
      unratedPack: true,
      pickedUnrated: true,
      delta: null,
    };
  }

  // 1. Always compute #1 Overall across the entire pack
  let overallBestEntry = ratedEntries[0];
  for (const entry of ratedEntries) {
    if (isStrictlyBetter(entry.value, overallBestEntry.value, metric)) {
      overallBestEntry = entry;
    }
  }
  const overallBestValue = overallBestEntry.value;
  const overallBestInstanceIds = new Set<string>();
  for (const entry of ratedEntries) {
    if (Math.abs(entry.value - overallBestValue) <= EPS) {
      overallBestInstanceIds.add(entry.card.instanceId);
    }
  }

  // 2. Determine pool for user's selected color identity
  const hasColorSelection = selectedColors.length > 0;
  const inColorEntries = hasColorSelection
    ? ratedEntries.filter((e) => matchesColorIdentity(e.card, selectedColors))
    : ratedEntries;

  const noCardsInColors = hasColorSelection && inColorEntries.length === 0;
  const colorFiltered = hasColorSelection && inColorEntries.length > 0;
  const targetPool = colorFiltered ? inColorEntries : ratedEntries;

  let bestEntry = targetPool[0];
  for (const entry of targetPool) {
    if (isStrictlyBetter(entry.value, bestEntry.value, metric)) {
      bestEntry = entry;
    }
  }

  const bestValue = bestEntry.value;
  const bestInstanceIds = new Set<string>();
  const marginInstanceIds = new Set<string>();

  for (const entry of targetPool) {
    if (Math.abs(entry.value - bestValue) <= EPS) {
      bestInstanceIds.add(entry.card.instanceId);
    }
    if (isWithinGraceMargin(entry.value, bestValue, metric)) {
      marginInstanceIds.add(entry.card.instanceId);
    }
  }

  const pickedUnrated = pickedValue === null;
  const pickedInColor =
    !colorFiltered || matchesColorIdentity(pickedCard, selectedColors);
  const offColor = !pickedUnrated && colorFiltered && !pickedInColor;

  const strictlyBest =
    !pickedUnrated &&
    pickedInColor &&
    bestInstanceIds.has(pickedCard.instanceId);
  const inMargin =
    !pickedUnrated &&
    pickedInColor &&
    marginInstanceIds.has(pickedCard.instanceId);
  const delta = pickedValue !== null ? Math.abs(bestValue - pickedValue) : null;

  return {
    pickedCard,
    pickedValue,
    bestCard: bestEntry.card,
    bestValue,
    bestInstanceIds,
    marginInstanceIds,
    overallBestCard: overallBestEntry.card,
    overallBestValue,
    overallBestInstanceIds,
    colorFiltered,
    offColor,
    noCardsInColors,
    correct: strictlyBest || inMargin,
    withinMargin: inMargin && !strictlyBest,
    unratedPack: false,
    pickedUnrated,
    delta,
  };
}

/**
 * Advances the 8-seat pod by 1 pick:
 * - Seat 0 (User) takes `pickedInstanceId`
 * - Seats 1..7 (Bots) each remove the lowest-ALSA card from their respective pack
 * - All 8 packs rotate 1 seat in `passDirection`
 * On Pick 9+, Seat 0 receives the exact wheeled packs (minus User's pick and the 7 bots' picks).
 */
export function advanceDraftPod(
  state: DraftPodState,
  pickedInstanceId: string,
  ratings: Record<string, CardRating>
): DraftPodState {
  if (state.packComplete) return state;

  const userPack = state.packs[0];
  const pickedCard = userPack.cards.find((c) => c.instanceId === pickedInstanceId);
  const nextDraftedPool = pickedCard
    ? [...state.draftedPool, pickedCard]
    : state.draftedPool;

  // Step 1: Each seat removes 1 card from its current pack
  const trimmedPacks: PodPack[] = state.packs.map((pack, seat) => {
    if (pack.cards.length === 0) return pack;
    if (seat === 0) {
      return {
        ...pack,
        cards: pack.cards.filter((c) => c.instanceId !== pickedInstanceId),
      };
    }
    const botIdx = selectBotPickIndex(pack.cards, ratings);
    if (botIdx < 0) return pack;
    return {
      ...pack,
      cards: pack.cards.filter((_, idx) => idx !== botIdx),
    };
  });

  // Step 2: Pass packs around the 8-seat pod
  // passDirection 'left': seat i passes to seat (i + 1) % 8 -> newPacks[j] = trimmedPacks[(j + 7) % 8]
  // passDirection 'right': seat i passes to seat (i + 7) % 8 -> newPacks[j] = trimmedPacks[(j + 1) % 8]
  const rotatedPacks: PodPack[] = new Array(POD_SIZE);
  for (let seat = 0; seat < POD_SIZE; seat++) {
    const fromSeat =
      state.passDirection === "left"
        ? (seat + POD_SIZE - 1) % POD_SIZE
        : (seat + 1) % POD_SIZE;
    rotatedPacks[seat] = trimmedPacks[fromSeat];
  }

  const nextUserCards = rotatedPacks[0]?.cards ?? [];
  const packComplete = nextUserCards.length === 0;

  return {
    ...state,
    pickNumber: packComplete ? state.pickNumber : state.pickNumber + 1,
    packs: rotatedPacks,
    draftedPool: nextDraftedPool,
    packComplete,
  };
}
