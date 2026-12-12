import type { PackCard } from "./types";

export interface DeckColumn {
  id: string;
  cards: PackCard[];
}

export interface DraftDeckState {
  columns: DeckColumn[];
  sideboard: PackCard[];
}

export interface ManaCurveBuckets {
  "0": number;
  "1": number;
  "2": number;
  "3": number;
  "4": number;
  "5": number;
  "6+": number;
}

export interface DeckStats {
  mainCount: number;
  sideboardCount: number;
  creatureCount: number;
  nonCreatureSpellCount: number;
  landCount: number;
  averageMv: number;
  curve: ManaCurveBuckets;
}

const EPSILON = 1e-9;
const AUTO_MATCH_THRESHOLD = 0.5;

let nextColumnSeq = 1;

function createColumnId(existingColumns: readonly DeckColumn[]): string {
  const existing = new Set(existingColumns.map((col) => col.id));
  let id = `col-${nextColumnSeq++}`;
  while (existing.has(id)) {
    id = `col-${nextColumnSeq++}`;
  }
  return id;
}

/**
 * Extracts normalized primary card type tokens from either MTGJSON `types`
 * arrays (e.g. `["Artifact", "Creature"]`) or full Scryfall/17Lands type lines
 * (e.g. `["Legendary Creature - Elemental Elk"]` or `["Instant // Land"]`).
 * Only inspects the front face (before `//`) and main types (before `—`/`–`/` - `).
 */
function extractFrontTypeTokens(card: PackCard): Set<string> {
  const tokens = new Set<string>();
  const rawTypes = Array.isArray(card.types) ? card.types : [];

  for (const entry of rawTypes) {
    if (typeof entry !== "string" || entry.trim().length === 0) continue;
    const frontFace = entry.split("//")[0];
    const mainTypesPart = frontFace.split(/\s*[—–]\s*|\s+-\s+/)[0];
    for (const part of mainTypesPart.trim().toLowerCase().split(/\s+/)) {
      if (part.length > 0) {
        tokens.add(part);
      }
    }
  }

  return tokens;
}

/**
 * Returns the card's numeric mana value (CMC), safely defaulting to `0` if
 * undefined/non-finite (including lands without an explicit manaValue).
 */
export function getCardManaValue(card: PackCard): number {
  const mv = card.manaValue;
  if (typeof mv === "number" && Number.isFinite(mv) && mv >= 0) {
    return mv;
  }
  return 0;
}

/**
 * Returns true if the card has the Creature card type (on its front face).
 */
export function isCreatureCard(card: PackCard): boolean {
  return extractFrontTypeTokens(card).has("creature");
}

/**
 * Returns true if the card is a basic or nonbasic Land (on its front face).
 */
export function isLandCard(card: PackCard): boolean {
  if (card.isBasicLand) return true;
  return extractFrontTypeTokens(card).has("land");
}

/**
 * Arithmetic mean of `getCardManaValue` across all cards in `column`, or `null`
 * if the column is empty.
 */
export function getColumnAverageMv(column: DeckColumn): number | null {
  if (column.cards.length === 0) return null;
  let sum = 0;
  for (const card of column.cards) {
    sum += getCardManaValue(card);
  }
  return sum / column.cards.length;
}

export function createEmptyDeckState(): DraftDeckState {
  return {
    columns: [],
    sideboard: [],
  };
}

function compareCardsByMvThenName(a: PackCard, b: PackCard): number {
  const mvDiff = getCardManaValue(a) - getCardManaValue(b);
  if (mvDiff !== 0) return mvDiff;
  const nameDiff = a.name.localeCompare(b.name);
  if (nameDiff !== 0) return nameDiff;
  return a.instanceId.localeCompare(b.instanceId);
}

function isSortedByMvThenName(cards: readonly PackCard[]): boolean {
  for (let i = 1; i < cards.length; i++) {
    if (compareCardsByMvThenName(cards[i - 1], cards[i]) > 0) {
      return false;
    }
  }
  return true;
}

/**
 * Inserts an auto-added card into a column. If the column has not been manually
 * reordered out of (manaValue, name) order, inserts in sorted position;
 * otherwise appends to preserve the user's manual vertical arrangement.
 */
function insertCardIntoColumnAuto(
  cards: readonly PackCard[],
  card: PackCard
): PackCard[] {
  if (cards.length === 0) return [card];
  if (!isSortedByMvThenName(cards)) {
    return [...cards, card];
  }

  const next = [...cards];
  let insertAt = next.length;
  for (let i = 0; i < next.length; i++) {
    if (compareCardsByMvThenName(card, next[i]) < 0) {
      insertAt = i;
      break;
    }
  }
  next.splice(insertAt, 0, card);
  return next;
}

function hasCardInstance(state: DraftDeckState, instanceId: string): boolean {
  for (const col of state.columns) {
    if (col.cards.some((c) => c.instanceId === instanceId)) return true;
  }
  return state.sideboard.some((c) => c.instanceId === instanceId);
}

interface ColumnMatch {
  index: number;
  diff: number;
  intDiff: number;
}

function columnHasLand(column: DeckColumn): boolean {
  return column.cards.some(isLandCard);
}

function isPureLandColumn(column: DeckColumn): boolean {
  return column.cards.length > 0 && column.cards.every(isLandCard);
}

function findBestColumnIndex(
  columns: readonly DeckColumn[],
  mv: number,
  maxDistance?: number,
  excludePureLandColumns = false
): number {
  let best: ColumnMatch | null = null;
  const roundedMv = Math.round(mv);

  for (let i = 0; i < columns.length; i++) {
    if (excludePureLandColumns && isPureLandColumn(columns[i])) continue;
    const avgMv = getColumnAverageMv(columns[i]);
    if (avgMv === null) continue;

    const diff = Math.abs(avgMv - mv);
    if (maxDistance !== undefined && diff > maxDistance + EPSILON) {
      continue;
    }

    const intDiff = Math.abs(Math.round(avgMv) - roundedMv);

    if (best === null) {
      best = { index: i, diff, intDiff };
      continue;
    }

    if (diff < best.diff - EPSILON) {
      best = { index: i, diff, intDiff };
    } else if (Math.abs(diff - best.diff) <= EPSILON) {
      if (intDiff < best.intDiff) {
        best = { index: i, diff, intDiff };
      }
      // Equal diff and equal integer match -> keep leftmost (smaller index).
    }
  }

  return best ? best.index : -1;
}

function clampInsertIndex(
  targetIndex: number | undefined,
  length: number
): number {
  if (targetIndex === undefined || !Number.isFinite(targetIndex)) {
    return length;
  }
  const idx = Math.floor(targetIndex);
  if (idx < 0) return 0;
  if (idx > length) return length;
  return idx;
}

interface RemovedCardResult {
  card: PackCard;
  source: "column" | "sideboard";
  sourceColumnId?: string;
  columns: DeckColumn[];
  sideboard: PackCard[];
}

/**
 * Removes a card by `instanceId` from either Main Deck columns or Sideboard,
 * without yet pruning empty columns (so callers can index columns cleanly first).
 */
function extractCard(
  state: DraftDeckState,
  instanceId: string
): RemovedCardResult | null {
  for (let cIdx = 0; cIdx < state.columns.length; cIdx++) {
    const col = state.columns[cIdx];
    const cardIdx = col.cards.findIndex((c) => c.instanceId === instanceId);
    if (cardIdx !== -1) {
      const card = col.cards[cardIdx];
      const nextCards = [
        ...col.cards.slice(0, cardIdx),
        ...col.cards.slice(cardIdx + 1),
      ];
      const nextColumns = state.columns.map((c, idx) =>
        idx === cIdx ? { ...c, cards: nextCards } : c
      );
      return {
        card,
        source: "column",
        sourceColumnId: col.id,
        columns: nextColumns,
        sideboard: state.sideboard,
      };
    }
  }

  const sbIdx = state.sideboard.findIndex((c) => c.instanceId === instanceId);
  if (sbIdx !== -1) {
    const card = state.sideboard[sbIdx];
    const nextSideboard = [
      ...state.sideboard.slice(0, sbIdx),
      ...state.sideboard.slice(sbIdx + 1),
    ];
    return {
      card,
      source: "sideboard",
      columns: state.columns,
      sideboard: nextSideboard,
    };
  }

  return null;
}

/**
 * Auto-places a newly drafted card into the Main Deck:
 * - Lands: if any existing column already contains a land, adds to that column
 *   (preferring the rightmost land column); otherwise appends a new column at
 *   the furthest right.
 * - Non-land cards (based on live average mana value of non-pure-land columns):
 *   - Case A: If any existing non-pure-land column has `|avgMv - mv| <= 0.5`,
 *     picks the closest one (tie-break: closest integer match, then leftmost).
 *   - Case B: Otherwise, if non-pure-land columns < `maxAutoColumns`, creates
 *     a new column inserted at ascending `avgMv` position (to the left of any
 *     pure-land columns on the right).
 *   - Case C: Otherwise, places the card into the non-pure-land column with
 *     minimum `|avgMv - mv|`.
 */
export function addDraftedCardToDeck(
  state: DraftDeckState,
  card: PackCard,
  maxAutoColumns = 6
): DraftDeckState {
  if (hasCardInstance(state, card.instanceId)) {
    return state;
  }

  // Lands go into an existing column containing lands, or a new furthest-right column.
  if (isLandCard(card)) {
    let landColIdx = -1;
    for (let i = state.columns.length - 1; i >= 0; i--) {
      if (columnHasLand(state.columns[i])) {
        landColIdx = i;
        break;
      }
    }

    if (landColIdx !== -1) {
      const nextColumns = state.columns.map((col, idx) =>
        idx === landColIdx
          ? { ...col, cards: insertCardIntoColumnAuto(col.cards, card) }
          : col
      );
      return {
        columns: nextColumns,
        sideboard: state.sideboard,
      };
    }

    const newLandColumn: DeckColumn = {
      id: createColumnId(state.columns),
      cards: [card],
    };
    return {
      columns: [...state.columns, newLandColumn],
      sideboard: state.sideboard,
    };
  }

  const effectiveMaxColumns = Math.max(1, Math.floor(maxAutoColumns));
  const mv = getCardManaValue(card);

  // Case A: Existing non-pure-land column within 0.5 of the card's mana value.
  const closeIdx = findBestColumnIndex(
    state.columns,
    mv,
    AUTO_MATCH_THRESHOLD,
    true
  );
  if (closeIdx !== -1) {
    const nextColumns = state.columns.map((col, idx) =>
      idx === closeIdx
        ? { ...col, cards: insertCardIntoColumnAuto(col.cards, card) }
        : col
    );
    return {
      columns: nextColumns,
      sideboard: state.sideboard,
    };
  }

  // Case B: Room to open a new spell column sorted horizontally by ascending avgMv
  // (keeping any pure-land column on the far right).
  const spellColumnCount = state.columns.filter(
    (col) => !isPureLandColumn(col)
  ).length;
  if (spellColumnCount < effectiveMaxColumns) {
    let insertIdx = state.columns.length;
    for (let i = 0; i < state.columns.length; i++) {
      const col = state.columns[i];
      if (isPureLandColumn(col)) {
        insertIdx = i;
        break;
      }
      const colAvg = getColumnAverageMv(col);
      if (colAvg !== null && colAvg > mv) {
        insertIdx = i;
        break;
      }
    }
    const newColumn: DeckColumn = {
      id: createColumnId(state.columns),
      cards: [card],
    };
    const nextColumns = [
      ...state.columns.slice(0, insertIdx),
      newColumn,
      ...state.columns.slice(insertIdx),
    ];
    return {
      columns: nextColumns,
      sideboard: state.sideboard,
    };
  }

  // Case C: At or above maxAutoColumns -> place into closest spell column by avgMv.
  const nearestIdx = findBestColumnIndex(state.columns, mv, undefined, true);
  if (nearestIdx !== -1) {
    const nextColumns = state.columns.map((col, idx) =>
      idx === nearestIdx
        ? { ...col, cards: insertCardIntoColumnAuto(col.cards, card) }
        : col
    );
    return {
      columns: nextColumns,
      sideboard: state.sideboard,
    };
  }

  // Defensive fallback if all existing columns were somehow empty.
  if (state.columns.length > 0) {
    const nextColumns = state.columns.map((col, idx) =>
      idx === 0 ? { ...col, cards: [card] } : col
    );
    return {
      columns: nextColumns,
      sideboard: state.sideboard,
    };
  }

  return {
    columns: [{ id: createColumnId(state.columns), cards: [card] }],
    sideboard: state.sideboard,
  };
}

/**
 * Moves a card from any Main Deck column or Sideboard into `targetColumnId` at
 * `targetIndex` (final position in target column after removal, or end if
 * omitted). Cleans up any source column that becomes empty (unless it is the
 * target column itself) and preserves exact manual ordering.
 */
export function moveCardToColumn(
  state: DraftDeckState,
  instanceId: string,
  targetColumnId: string,
  targetIndex?: number
): DraftDeckState {
  if (!state.columns.some((col) => col.id === targetColumnId)) {
    return state;
  }

  const extracted = extractCard(state, instanceId);
  if (!extracted) {
    return state;
  }

  const nextColumns: DeckColumn[] = [];
  for (const col of extracted.columns) {
    if (col.id === targetColumnId) {
      const insertAt = clampInsertIndex(targetIndex, col.cards.length);
      const nextCards = [
        ...col.cards.slice(0, insertAt),
        extracted.card,
        ...col.cards.slice(insertAt),
      ];
      nextColumns.push({ ...col, cards: nextCards });
    } else if (col.cards.length > 0) {
      nextColumns.push(col);
    }
  }

  return {
    columns: nextColumns,
    sideboard: extracted.sideboard,
  };
}

/**
 * Moves a card from any Main Deck column or Sideboard into a newly created
 * column inserted at `insertAtColumnIndex` (defaults to end of `columns`),
 * cleaning up any emptied source column.
 */
export function moveCardToNewColumn(
  state: DraftDeckState,
  instanceId: string,
  insertAtColumnIndex?: number
): DraftDeckState {
  const extracted = extractCard(state, instanceId);
  if (!extracted) {
    return state;
  }

  const newColumn: DeckColumn = {
    id: createColumnId(extracted.columns),
    cards: [extracted.card],
  };

  // Insert relative to pre-cleanup column indices so dropping between columns
  // stays accurate even if the source column becomes empty and is removed.
  const insertAt = clampInsertIndex(
    insertAtColumnIndex,
    extracted.columns.length
  );
  const withInserted = [
    ...extracted.columns.slice(0, insertAt),
    newColumn,
    ...extracted.columns.slice(insertAt),
  ];

  const nextColumns = withInserted.filter((col) => col.cards.length > 0);

  return {
    columns: nextColumns,
    sideboard: extracted.sideboard,
  };
}

/**
 * Moves a card from any Main Deck column (or reorders within Sideboard) to
 * `sideboard` at `targetIndex` (or end if omitted), cleaning up any emptied
 * Main Deck column.
 */
export function moveCardToSideboard(
  state: DraftDeckState,
  instanceId: string,
  targetIndex?: number
): DraftDeckState {
  const extracted = extractCard(state, instanceId);
  if (!extracted) {
    return state;
  }

  const insertAt = clampInsertIndex(targetIndex, extracted.sideboard.length);
  const nextSideboard = [
    ...extracted.sideboard.slice(0, insertAt),
    extracted.card,
    ...extracted.sideboard.slice(insertAt),
  ];

  const nextColumns = extracted.columns.filter((col) => col.cards.length > 0);

  return {
    columns: nextColumns,
    sideboard: nextSideboard,
  };
}

/**
 * Removes a card from `sideboard` and auto-places it into Main Deck using
 * `addDraftedCardToDeck`, respecting live column average mana values.
 */
export function moveCardFromSideboardToDeck(
  state: DraftDeckState,
  instanceId: string,
  maxAutoColumns = 6
): DraftDeckState {
  const sbIdx = state.sideboard.findIndex((c) => c.instanceId === instanceId);
  if (sbIdx === -1) {
    return state;
  }

  const card = state.sideboard[sbIdx];
  const nextSideboard = [
    ...state.sideboard.slice(0, sbIdx),
    ...state.sideboard.slice(sbIdx + 1),
  ];

  return addDraftedCardToDeck(
    {
      columns: state.columns,
      sideboard: nextSideboard,
    },
    card,
    maxAutoColumns
  );
}

/**
 * Re-buckets all Main Deck cards cleanly by mana value (ascending columns,
 * capped at `maxAutoColumns`), preserving Sideboard unchanged.
 */
export function sortDeckByManaValue(
  state: DraftDeckState,
  maxAutoColumns = 6
): DraftDeckState {
  const allMainCards: PackCard[] = [];
  for (const col of state.columns) {
    for (const card of col.cards) {
      allMainCards.push(card);
    }
  }

  if (allMainCards.length === 0) {
    return {
      columns: [],
      sideboard: [...state.sideboard],
    };
  }

  allMainCards.sort(compareCardsByMvThenName);

  let rebuilt: DraftDeckState = {
    columns: [],
    sideboard: [],
  };
  for (const card of allMainCards) {
    rebuilt = addDraftedCardToDeck(rebuilt, card, maxAutoColumns);
  }

  return {
    columns: rebuilt.columns,
    sideboard: [...state.sideboard],
  };
}

function getCardTypeGroupRank(card: PackCard): number {
  if (isLandCard(card)) return 2;
  if (isCreatureCard(card)) return 0;
  return 1;
}

/**
 * Sorts cards within each Main Deck column so Creatures appear first, followed
 * by Non-Creature Spells, then Lands (ordered by mana value then name within
 * each group), while keeping existing columns and Sideboard unchanged.
 */
export function sortDeckByCreatureSplit(state: DraftDeckState): DraftDeckState {
  const nextColumns = state.columns
    .filter((col) => col.cards.length > 0)
    .map((col) => ({
      ...col,
      cards: [...col.cards].sort((a, b) => {
        const groupDiff = getCardTypeGroupRank(a) - getCardTypeGroupRank(b);
        if (groupDiff !== 0) return groupDiff;
        return compareCardsByMvThenName(a, b);
      }),
    }));

  return {
    columns: nextColumns,
    sideboard: [...state.sideboard],
  };
}

/**
 * Computes MTGA-style deck composition stats and non-land spell mana curve.
 */
export function getDeckStats(state: DraftDeckState): DeckStats {
  let mainCount = 0;
  let creatureCount = 0;
  let nonCreatureSpellCount = 0;
  let landCount = 0;
  let spellMvSum = 0;
  let spellCount = 0;

  const curve: ManaCurveBuckets = {
    "0": 0,
    "1": 0,
    "2": 0,
    "3": 0,
    "4": 0,
    "5": 0,
    "6+": 0,
  };

  for (const col of state.columns) {
    for (const card of col.cards) {
      mainCount++;

      if (isLandCard(card)) {
        landCount++;
        continue;
      }

      if (isCreatureCard(card)) {
        creatureCount++;
      } else {
        nonCreatureSpellCount++;
      }

      const mv = getCardManaValue(card);
      spellMvSum += mv;
      spellCount++;

      if (mv <= 0) {
        curve["0"]++;
      } else if (mv <= 1) {
        curve["1"]++;
      } else if (mv <= 2) {
        curve["2"]++;
      } else if (mv <= 3) {
        curve["3"]++;
      } else if (mv <= 4) {
        curve["4"]++;
      } else if (mv <= 5) {
        curve["5"]++;
      } else {
        curve["6+"]++;
      }
    }
  }

  return {
    mainCount,
    sideboardCount: state.sideboard.length,
    creatureCount,
    nonCreatureSpellCount,
    landCount,
    averageMv: spellCount > 0 ? spellMvSum / spellCount : 0,
    curve,
  };
}
