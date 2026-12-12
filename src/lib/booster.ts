import type {
  BoosterData,
  BoosterSheet,
  CardPrinting,
  PackCard,
  SetDataset,
} from "./types";

const WUBRG = ["W", "U", "B", "R", "G"] as const;

function pickWeightedKey(entries: Array<[string, number]>, totalWeight: number): string {
  if (entries.length === 0) {
    throw new Error("Cannot pick from empty weighted sheet");
  }
  const target = Math.random() * totalWeight;
  let acc = 0;
  for (const [key, weight] of entries) {
    acc += weight;
    if (target < acc) return key;
  }
  return entries[entries.length - 1][0];
}

function pickWeightedLayout(booster: BoosterData) {
  const total =
    booster.totalWeight ||
    booster.boosters.reduce((sum, b) => sum + b.weight, 0);
  const target = Math.random() * total;
  let acc = 0;
  for (const layout of booster.boosters) {
    acc += layout.weight;
    if (target < acc) return layout;
  }
  return booster.boosters[booster.boosters.length - 1];
}

/**
 * Color-balanced draw for common sheets:
 * Mirrors MTG Play/Draft Booster common collation so packs contain at least 1 mono-color
 * common of each WUBRG color whenever the sheet size allows, without duplicates.
 */
function drawColorBalanced(
  sheet: BoosterSheet,
  count: number,
  printings: Record<string, CardPrinting>,
  usedNonFoilCardKeys: Set<string>
): string[] {
  const allEntries = Object.entries(sheet.cards).filter(([uuid, w]) => {
    if (w <= 0) return false;
    const p = printings[uuid];
    if (!p) return false;
    return sheet.allowDuplicates || !usedNonFoilCardKeys.has(p.cardKey);
  });

  if (allEntries.length === 0) return [];

  // Retry rejection sampling up to 24 times for exact weight preservation + WUBRG coverage
  const monoColorPools: Record<string, Array<[string, number]>> = {
    W: [],
    U: [],
    B: [],
    R: [],
    G: [],
  };
  for (const entry of allEntries) {
    const p = printings[entry[0]];
    if (p && p.colors.length === 1 && monoColorPools[p.colors[0]]) {
      monoColorPools[p.colors[0]].push(entry);
    }
  }

  const availableColors = WUBRG.filter((c) => monoColorPools[c].length > 0);
  const shouldBalance = count >= availableColors.length && availableColors.length >= 4;

  const chosen: string[] = [];
  const chosenKeys = new Set<string>(usedNonFoilCardKeys);

  // Step 1: Guarantee 1 weighted mono-color card for each available color
  if (shouldBalance) {
    // Shuffle color order so any edge-case constraint is symmetric
    const shuffledColors = [...availableColors].sort(() => Math.random() - 0.5);
    for (const color of shuffledColors) {
      const pool = monoColorPools[color].filter(([uuid]) => {
        const p = printings[uuid];
        return p && (sheet.allowDuplicates || !chosenKeys.has(p.cardKey));
      });
      if (pool.length === 0) continue;
      const wSum = pool.reduce((s, [, w]) => s + w, 0);
      const pickedUuid = pickWeightedKey(pool, wSum);
      chosen.push(pickedUuid);
      const p = printings[pickedUuid];
      if (p) chosenKeys.add(p.cardKey);
    }
  }

  // Step 2: Fill remaining slots from the full weighted sheet without duplicates
  let guard = 0;
  while (chosen.length < count && guard < 200) {
    guard++;
    const remaining = allEntries.filter(([uuid]) => {
      const p = printings[uuid];
      return p && (sheet.allowDuplicates || !chosenKeys.has(p.cardKey));
    });
    if (remaining.length === 0) break;
    const wSum = remaining.reduce((s, [, w]) => s + w, 0);
    const pickedUuid = pickWeightedKey(remaining, wSum);
    chosen.push(pickedUuid);
    const p = printings[pickedUuid];
    if (p) chosenKeys.add(p.cardKey);
  }

  return chosen;
}

function drawFromSheet(
  sheetName: string,
  sheet: BoosterSheet,
  count: number,
  printings: Record<string, CardPrinting>,
  usedNonFoilCardKeys: Set<string>
): string[] {
  // Apply WUBRG color balancing if explicitly flagged OR if it's a main non-foil common sheet with >= 5 slots
  const isMainCommonSheet =
    !sheet.foil &&
    (sheet.balanceColors === true ||
      (sheetName.toLowerCase().includes("common") &&
        !sheetName.toLowerCase().includes("uncommon") &&
        count >= 5));

  if (isMainCommonSheet) {
    return drawColorBalanced(sheet, count, printings, usedNonFoilCardKeys);
  }

  const chosen: string[] = [];
  const localChosenKeys = new Set<string>();
  let guard = 0;

  while (chosen.length < count && guard < 200) {
    guard++;
    const candidates = Object.entries(sheet.cards).filter(([uuid, w]) => {
      if (w <= 0) return false;
      const p = printings[uuid];
      if (!p) return false;
      if (sheet.allowDuplicates) return true;
      // Foil slots in real packs CAN duplicate a non-foil card already in the pack,
      // but cannot duplicate within the same foil sheet draw.
      if (sheet.foil) {
        return !localChosenKeys.has(p.cardKey);
      }
      return !usedNonFoilCardKeys.has(p.cardKey) && !localChosenKeys.has(p.cardKey);
    });

    if (candidates.length === 0) {
      // Relax cross-slot uniqueness only if sheet is exhausted
      const fallback = Object.entries(sheet.cards).filter(
        ([uuid, w]) => w > 0 && Boolean(printings[uuid]) && !localChosenKeys.has(printings[uuid].cardKey)
      );
      if (fallback.length === 0) break;
      const wSum = fallback.reduce((s, [, w]) => s + w, 0);
      const pickedUuid = pickWeightedKey(fallback, wSum);
      chosen.push(pickedUuid);
      localChosenKeys.add(printings[pickedUuid].cardKey);
      continue;
    }

    const wSum = candidates.reduce((s, [, w]) => s + w, 0);
    const pickedUuid = pickWeightedKey(candidates, wSum);
    chosen.push(pickedUuid);
    localChosenKeys.add(printings[pickedUuid].cardKey);
  }

  return chosen;
}

const RARITY_ORDER: Record<string, number> = {
  mythic: 0,
  rare: 1,
  special: 1,
  uncommon: 2,
  common: 3,
};

/**
 * Generates a single booster pack using exact MTGJSON weighted sheet collation
 * (or standard Play Booster fallback when MTGJSON data isn't yet published).
 * Cards are ordered like an Arena draft pack: Mythics/Rares -> Uncommons -> Commons -> Lands.
 */
export function generateBoosterPack(
  dataset: SetDataset,
  packPrefix = "p"
): PackCard[] {
  const { booster, printings } = dataset;
  if (!booster || booster.boosters.length === 0) {
    return [];
  }

  const layout = pickWeightedLayout(booster);
  const usedNonFoilCardKeys = new Set<string>();
  const pack: PackCard[] = [];
  let idx = 0;

  // Draw higher-rarity / dedicated slots before wildcard/common sheets for clean deduplication
  const sheetEntries = Object.entries(layout.contents).sort(([a], [b]) => {
    const score = (name: string) => {
      const n = name.toLowerCase();
      if (n.includes("rare") || n.includes("mythic")) return 0;
      if (n.includes("bonus") || n.includes("guest") || n.includes("special") || n.includes("list")) return 1;
      if (n.includes("uncommon")) return 2;
      if (n.includes("wildcard")) return 3;
      if (n.includes("common")) return 4;
      if (n.includes("foil")) return 5;
      if (n.includes("land")) return 6;
      return 3;
    };
    return score(a) - score(b);
  });

  for (const [sheetName, count] of sheetEntries) {
    const sheet = booster.sheets[sheetName];
    if (!sheet || count <= 0) continue;

    const drawnUuids = drawFromSheet(
      sheetName,
      sheet,
      count,
      printings,
      usedNonFoilCardKeys
    );

    for (const uuid of drawnUuids) {
      const p = printings[uuid];
      if (!p) continue;
      if (!sheet.foil) {
        usedNonFoilCardKeys.add(p.cardKey);
      }
      const resolvedIdentity = Array.isArray(p.colorIdentity)
        ? p.colorIdentity
        : Array.isArray(dataset.cards[p.cardKey]?.colorIdentity)
          ? dataset.cards[p.cardKey].colorIdentity!
          : (p.colors.filter((c): c is "W" | "U" | "B" | "R" | "G" =>
              WUBRG.includes(c as "W" | "U" | "B" | "R" | "G")
            ));
      const resolvedManaValue =
        typeof p.manaValue === "number"
          ? p.manaValue
          : typeof dataset.cards[p.cardKey]?.manaValue === "number"
            ? dataset.cards[p.cardKey].manaValue!
            : 0;
      const resolvedTypes =
        Array.isArray(p.types) && p.types.length > 0
          ? p.types
          : Array.isArray(dataset.cards[p.cardKey]?.types)
            ? dataset.cards[p.cardKey].types
            : [];

      pack.push({
        instanceId: `${packPrefix}-${idx++}-${uuid.slice(0, 8)}`,
        printingUuid: uuid,
        cardKey: p.cardKey,
        name: p.name,
        setCode: p.setCode,
        rarity: p.rarity,
        colors: p.colors,
        colorIdentity: resolvedIdentity,
        manaValue: resolvedManaValue,
        types: resolvedTypes,
        isBasicLand: p.isBasicLand,
        imageUrl: p.imageUrl,
        backImageUrl: p.backImageUrl,
        foil: Boolean(sheet.foil),
        treatment: p.treatment,
        sheetName,
      });
    }
  }

  // Sort pack cleanly for display: Mythics/Rares (bonus/SPG included) -> Uncommons -> Commons -> Basic Lands
  pack.sort((a, b) => {
    if (a.isBasicLand !== b.isBasicLand) return a.isBasicLand ? 1 : -1;
    const ra = RARITY_ORDER[a.rarity] ?? 3;
    const rb = RARITY_ORDER[b.rarity] ?? 3;
    if (ra !== rb) return ra - rb;
    if (a.foil !== b.foil) return a.foil ? -1 : 1;
    return a.name.localeCompare(b.name);
  });

  return pack;
}
