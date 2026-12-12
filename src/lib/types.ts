export type DraftFormat = "PremierDraft" | "QuickDraft";
export type QuizMetric = "gihWr" | "alsa";
export type GameMode = "higher-lower" | "draft-sim";
export type ManaColor = "W" | "U" | "B" | "R" | "G";

export interface CardRating {
  /** Game in Hand Win Rate as decimal (0.0 - 1.0), or null when 17Lands hides it for low n */
  gihWr: number | null;
  /** Number of games in hand (n for GIH WR) */
  gihN: number;
  /** Average Last Seen At (1.0 - 15.0, lower = drafted earlier), or null when n is too low */
  alsa: number | null;
  /** Number of times seen in draft (n for ALSA) */
  seenN: number;
  /** Opening hand win rate (optional reference) */
  ohWr: number | null;
  /** Improvement when drawn (optional reference) */
  iwd: number | null;
}

export interface CanonicalCard {
  key: string;
  name: string;
  mtgaId?: number;
  color: string;
  colorIdentity?: ManaColor[];
  rarity: string;
  types: string[];
  manaValue?: number;
  imageUrl: string;
  backImageUrl?: string;
  isBasicLand: boolean;
  /** True when the card can appear in Play/Draft booster packs for this set */
  inPacks: boolean;
}

export interface CardPrinting {
  uuid: string;
  cardKey: string;
  name: string;
  setCode: string;
  number: string;
  rarity: string;
  colors: string[];
  colorIdentity?: ManaColor[];
  manaValue?: number;
  types?: string[];
  isBasicLand: boolean;
  imageUrl: string;
  backImageUrl?: string;
  treatment?: string;
}

export interface BoosterSheet {
  foil: boolean;
  balanceColors?: boolean;
  allowDuplicates?: boolean;
  totalWeight: number;
  /** Printing UUID -> integer print-run weight */
  cards: Record<string, number>;
}

export interface BoosterLayout {
  weight: number;
  /** Sheet name -> number of cards drawn from this sheet */
  contents: Record<string, number>;
}

export interface BoosterData {
  source: "mtgjson" | "fallback";
  boosterType: string;
  totalWeight: number;
  boosters: BoosterLayout[];
  sheets: Record<string, BoosterSheet>;
}

export interface CatalogSet {
  code: string;
  scryfallCode: string;
  name: string;
  releasedAt: string;
  releaseYear: number;
  iconSvgUri: string;
  formats: DraftFormat[];
  hasData: boolean;
  collationSource: "mtgjson" | "fallback" | "none";
  updatedAt: string | null;
}

export interface Catalog {
  version: number;
  lastPullAt: string;
  sets: CatalogSet[];
}

export interface SetDataset {
  meta: CatalogSet & {
    boosterType: string;
    sourceSetCodes: string[];
  };
  ratings: Partial<Record<DraftFormat, Record<string, CardRating>>>;
  cards: Record<string, CanonicalCard>;
  printings: Record<string, CardPrinting>;
  booster: BoosterData;
}

/** A single concrete card instance generated inside a simulated booster pack */
export interface PackCard {
  /** Unique instance id within this draft pod (allows two copies across foil/nonfoil slots) */
  instanceId: string;
  printingUuid: string;
  cardKey: string;
  name: string;
  setCode: string;
  rarity: string;
  colors: string[];
  colorIdentity: ManaColor[];
  manaValue: number;
  types: string[];
  isBasicLand: boolean;
  imageUrl: string;
  backImageUrl?: string;
  foil: boolean;
  treatment?: string;
  sheetName: string;
}

export interface HistoryEntry {
  id: string;
  roundLabel: string;
  correct: boolean;
  withinMargin: boolean;
  pickedName: string;
  pickedValue: number | null;
  bestName: string;
  bestValue: number | null;
  delta: number | null;
  /** For Higher/Lower, the opposing card name */
  otherName?: string;
  otherValue?: number | null;
}
