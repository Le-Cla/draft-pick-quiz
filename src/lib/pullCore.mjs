import fs from "node:fs/promises";
import path from "node:path";

const HEADERS_17LANDS = {
  "User-Agent":
    "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
  Accept: "application/json, text/plain, */*",
  Referer: "https://www.17lands.com/card_data",
};

const HEADERS_SCRYFALL = {
  "User-Agent": "DraftPickQuiz/1.0 (https://draftpickquiz.vercel.app)",
  Accept: "application/json",
};

const TARGET_FORMATS = ["PremierDraft", "QuickDraft"];

// Epilogue / micro non-draft sets that share `expansion` set_type on Scryfall
// but don't have standalone 14-15 card Draft/Play Boosters.
const NON_STANDALONE_DRAFT_SETS = new Set(["MAT"]);

const BASIC_LAND_NAMES = new Set([
  "plains",
  "island",
  "swamp",
  "mountain",
  "forest",
  "wastes",
  "snow-covered plains",
  "snow-covered island",
  "snow-covered swamp",
  "snow-covered mountain",
  "snow-covered forest",
  "snow-covered wastes",
]);

const DFC_LAYOUTS = new Set([
  "transform",
  "modal_dfc",
  "reversible_card",
]);

const MTG_CARD_TYPES = new Set([
  "Artifact",
  "Battle",
  "Conspiracy",
  "Creature",
  "Dungeon",
  "Enchantment",
  "Instant",
  "Kindred",
  "Land",
  "Phenomenon",
  "Plane",
  "Planeswalker",
  "Scheme",
  "Sorcery",
  "Tribal",
  "Vanguard",
]);

function parseScryfallTypes(typeLine) {
  if (!typeLine || typeof typeLine !== "string") return [];
  const front = typeLine.split("//")[0];
  const mainPart = front.split(/\u2014|\s+-\s+/)[0];
  return mainPart
    .trim()
    .split(/\s+/)
    .filter((token) => MTG_CARD_TYPES.has(token));
}

export function sleep(ms) {
  return new Promise((resolve) => setTimeout(resolve, ms));
}

export function normalizeName(name) {
  if (!name) return "";
  return String(name)
    .toLowerCase()
    .replace(/[\u2018\u2019`]/g, "'")
    .replace(/[\u201C\u201D]/g, '"')
    .replace(/\s+/g, " ")
    .trim();
}

export function frontFaceName(name) {
  if (!name) return "";
  const idx = String(name).indexOf(" // ");
  return idx >= 0 ? String(name).slice(0, idx).trim() : String(name).trim();
}

export function isBasicLandName(name) {
  return BASIC_LAND_NAMES.has(normalizeName(frontFaceName(name)));
}

export function scryfallImageUrl(scryfallId, face = "front") {
  if (!scryfallId || scryfallId.length < 4) return "";
  return `https://cards.scryfall.io/normal/${face}/${scryfallId[0]}/${scryfallId[1]}/${scryfallId}.jpg`;
}

async function fetchJson(url, headers = {}, retries = 2) {
  let lastErr;
  for (let attempt = 0; attempt <= retries; attempt++) {
    try {
      const res = await fetch(url, { headers });
      if (res.status === 404) return { ok: false, status: 404, data: null };
      if (res.status === 429) {
        await sleep(1500 * (attempt + 1));
        continue;
      }
      if (!res.ok) {
        throw new Error(`HTTP ${res.status} for ${url}`);
      }
      const data = await res.json();
      return { ok: true, status: res.status, data };
    } catch (err) {
      lastErr = err;
      if (attempt < retries) {
        await sleep(700 * (attempt + 1));
      }
    }
  }
  throw lastErr;
}

/**
 * Fetches 17Lands filter metadata + Scryfall sets catalog and deterministically
 * returns all strictly Standard-legal paper draft sets (newest -> oldest).
 */
export async function fetchEligibleSets(log = () => {}) {
  log("Fetching 17Lands expansion list and Scryfall sets catalog...");
  const [filtersRes, sfSetsRes] = await Promise.all([
    fetchJson("https://www.17lands.com/data/filters", HEADERS_17LANDS),
    fetchJson("https://api.scryfall.com/sets", HEADERS_SCRYFALL),
  ]);

  if (!filtersRes.ok || !filtersRes.data) {
    throw new Error("Failed to fetch 17Lands /data/filters");
  }
  if (!sfSetsRes.ok || !sfSetsRes.data?.data) {
    throw new Error("Failed to fetch Scryfall /sets");
  }

  const filters = filtersRes.data;
  const sfSets = sfSetsRes.data.data;

  const sfByArena = new Map();
  const sfByCode = new Map();
  for (const s of sfSets) {
    if (s.code) sfByCode.set(s.code.toUpperCase(), s);
    if (s.arena_code) sfByArena.set(s.arena_code.toUpperCase(), s);
  }

  const eligible = [];
  const seenCodes = new Set();

  for (const rawExp of filters.expansions || []) {
    const expCode = String(rawExp).trim();
    const upper = expCode.toUpperCase();
    if (seenCodes.has(upper)) continue;

    const sf = sfByArena.get(upper) || sfByCode.get(upper);
    if (!sf) continue;

    // Strictly Standard-legal paper draft sets:
    // - paper only (digital === false) -> drops Alchemy, Arena-only (OM1, PIO, SIR, KLR, AKR, HBG)
    // - premier expansion or core set -> drops supplemental draft_innovation (MH3, LTR, DBL) & masters
    // - no parent_set_code -> drops companion/epilogue sub-sets like MAT (March of the Machine: The Aftermath)
    // - >= 100 cards -> drops micro non-draft sets
    if (sf.digital) continue;
    if (sf.set_type !== "expansion" && sf.set_type !== "core") continue;
    if (sf.parent_set_code) continue;
    if (NON_STANDALONE_DRAFT_SETS.has(upper)) continue;
    if ((sf.card_count ?? 0) < 100) continue;

    const rawFormats = filters.formats_by_expansion?.[expCode] || [];
    const formats = TARGET_FORMATS.filter((f) => rawFormats.includes(f));
    if (formats.length === 0) continue;

    seenCodes.add(upper);
    const releasedAt = sf.released_at || "2019-01-01";
    const releaseYear = Number(releasedAt.slice(0, 4)) || 2020;

    eligible.push({
      code: expCode,
      scryfallCode: sf.code.toLowerCase(),
      name: sf.name,
      releasedAt,
      releaseYear,
      iconSvgUri:
        sf.icon_svg_uri ||
        `https://svgs.scryfall.io/sets/${sf.code.toLowerCase()}.svg`,
      formats,
    });
  }

  eligible.sort((a, b) => b.releasedAt.localeCompare(a.releasedAt));
  return eligible;
}

/**
 * Fetches 17Lands Card Data ratings for a single expansion & format using ALL_TIME.
 * Preserves 17Lands' exact null values for low sample sizes (n too low).
 */
export async function fetch17LandsFormatRatings(expansionCode, format) {
  const url = `https://www.17lands.com/api/card_data?expansion=${encodeURIComponent(
    expansionCode
  )}&event_type=${encodeURIComponent(format)}&time_period=ALL_TIME`;

  const res = await fetchJson(url, HEADERS_17LANDS);
  if (!res.ok || !res.data) return [];
  return Array.isArray(res.data) ? res.data : res.data.data || [];
}

function detectTreatment(card, mainSetCode) {
  const cardSet = (card.setCode || mainSetCode || "").toUpperCase();
  const mainUpper = (mainSetCode || "").toUpperCase();
  if (cardSet === "SPG") return "Special Guest";
  if (cardSet && mainUpper && cardSet !== mainUpper) return "Bonus Sheet";

  const effects = Array.isArray(card.frameEffects) ? card.frameEffects : [];
  if (effects.includes("showcase")) return "Showcase";
  if (card.borderColor === "borderless") return "Borderless";
  if (effects.includes("extendedart")) return "Extended Art";
  if (effects.includes("inverted") || effects.includes("etched")) return "Alt Art";
  return undefined;
}

/**
 * Fetches Scryfall card details in 75-card batches (550ms rate-limit safe)
 * ONLY used as a fallback when MTGJSON hasn't published a brand-new set yet.
 */
async function fetchScryfallFallbackCards(cards17, scryfallSetCode, log) {
  const results = new Map();
  const uniqueNames = [...new Set(cards17.map((c) => c.name).filter(Boolean))];
  log(
    `  Fetching Scryfall fallback metadata for ${uniqueNames.length} cards (${scryfallSetCode})...`
  );

  for (let i = 0; i < uniqueNames.length; i += 75) {
    const batch = uniqueNames.slice(i, i + 75);
    const identifiers = batch.map((name) => ({ name, set: scryfallSetCode }));
    try {
      const res = await fetch("https://api.scryfall.com/cards/collection", {
        method: "POST",
        headers: {
          ...HEADERS_SCRYFALL,
          "Content-Type": "application/json",
        },
        body: JSON.stringify({ identifiers }),
      });
      if (res.ok) {
        const json = await res.json();
        for (const sfCard of json.data || []) {
          results.set(normalizeName(sfCard.name), sfCard);
          results.set(normalizeName(frontFaceName(sfCard.name)), sfCard);
        }
        // Retry not_found cards (e.g. bonus sheet / SPG) by exact name without set code
        const missing = (json.not_found || [])
          .map((item) => item.name)
          .filter(Boolean);
        if (missing.length > 0) {
          await sleep(550);
          const retryRes = await fetch(
            "https://api.scryfall.com/cards/collection",
            {
              method: "POST",
              headers: {
                ...HEADERS_SCRYFALL,
                "Content-Type": "application/json",
              },
              body: JSON.stringify({
                identifiers: missing.map((name) => ({ name })),
              }),
            }
          );
          if (retryRes.ok) {
            const retryJson = await retryRes.json();
            for (const sfCard of retryJson.data || []) {
              results.set(normalizeName(sfCard.name), sfCard);
              results.set(normalizeName(frontFaceName(sfCard.name)), sfCard);
            }
          }
        }
      }
    } catch {
      // Non-fatal: 17Lands own image URLs serve as backup
    }
    if (i + 75 < uniqueNames.length) {
      await sleep(550);
    }
  }
  return results;
}

/**
 * Builds a deterministic standard Play Booster fallback when MTGJSON doesn't
 * yet have booster collation published for a brand-new set.
 */
function buildFallbackBooster(cardsMap, mainSetCode) {
  const printings = {};
  const commons = {};
  const uncommons = {};
  const rareMythics = {};
  const wildcards = {};
  const foils = {};
  const lands = {};

  for (const card of Object.values(cardsMap)) {
    const uuid = `fb-${card.key.replace(/[^a-z0-9]/g, "-")}`;
    const colors = card.color ? card.color.split("") : [];
    const colorIdentity = Array.isArray(card.colorIdentity)
      ? card.colorIdentity
      : colors;
    const manaValue = typeof card.manaValue === "number" ? card.manaValue : 0;
    const types = Array.isArray(card.types) ? card.types : [];
    printings[uuid] = {
      uuid,
      cardKey: card.key,
      name: card.name,
      setCode: mainSetCode.toUpperCase(),
      number: String(card.mtgaId || "0"),
      rarity: card.rarity,
      colors,
      colorIdentity,
      manaValue,
      types,
      isBasicLand: card.isBasicLand,
      imageUrl: card.imageUrl,
      ...(card.backImageUrl ? { backImageUrl: card.backImageUrl } : {}),
    };

    if (card.isBasicLand) {
      lands[uuid] = 1;
      continue;
    }

    card.inPacks = true;
    const r = card.rarity;
    if (r === "common") {
      commons[uuid] = 1;
      wildcards[uuid] = 4;
      foils[uuid] = 4;
    } else if (r === "uncommon") {
      uncommons[uuid] = 1;
      wildcards[uuid] = 4;
      foils[uuid] = 4;
    } else if (r === "rare") {
      rareMythics[uuid] = 2;
      wildcards[uuid] = 2;
      foils[uuid] = 2;
    } else if (r === "mythic") {
      rareMythics[uuid] = 1;
      wildcards[uuid] = 1;
      foils[uuid] = 1;
    } else {
      commons[uuid] = 1;
      wildcards[uuid] = 2;
      foils[uuid] = 2;
    }
  }

  const sumWeights = (obj) =>
    Object.values(obj).reduce((acc, w) => acc + w, 0);

  const hasLands = Object.keys(lands).length > 0;
  const contents = {
    common: hasLands ? 7 : 8,
    uncommon: 3,
    rareMythic: 1,
    wildcard: 1,
    foil: 1,
    ...(hasLands ? { land: 1 } : {}),
  };

  const sheets = {
    common: {
      foil: false,
      balanceColors: true,
      allowDuplicates: false,
      totalWeight: sumWeights(commons),
      cards: commons,
    },
    uncommon: {
      foil: false,
      allowDuplicates: false,
      totalWeight: sumWeights(uncommons),
      cards: uncommons,
    },
    rareMythic: {
      foil: false,
      allowDuplicates: false,
      totalWeight: sumWeights(rareMythics),
      cards: rareMythics,
    },
    wildcard: {
      foil: false,
      allowDuplicates: false,
      totalWeight: sumWeights(wildcards),
      cards: wildcards,
    },
    foil: {
      foil: true,
      allowDuplicates: false,
      totalWeight: sumWeights(foils),
      cards: foils,
    },
    ...(hasLands
      ? {
          land: {
            foil: false,
            allowDuplicates: false,
            totalWeight: sumWeights(lands),
            cards: lands,
          },
        }
      : {}),
  };

  return {
    printings,
    booster: {
      source: "fallback",
      boosterType: "fallback",
      totalWeight: 1,
      boosters: [{ weight: 1, contents }],
      sheets,
    },
    sourceSetCodes: [mainSetCode.toUpperCase()],
  };
}

/**
 * Pulls and merges a single set from 17Lands + MTGJSON (or Scryfall fallback).
 * If `existingSet` already has exact `mtgjson` collation and `refreshCollation` is false,
 * reuses cached printings & booster sheets and only refreshes 17Lands winrates.
 */
export async function pullSingleSet(
  setInfo,
  { existingSet = null, refreshCollation = false, mtgjsonCache = new Map(), log = () => {} } = {}
) {
  const { code, scryfallCode, formats } = setInfo;
  const ratingsByFormat = {};
  const all17CardsByKey = new Map();
  const mtgaIdToKey = new Map();
  const fullNameToKey = new Map();
  const frontNameToKey = new Map();

  // 1. Fetch 17Lands ratings for PremierDraft and QuickDraft
  for (const format of formats) {
    log(`  Fetching 17Lands ${code} (${format})...`);
    const rows = await fetch17LandsFormatRatings(code, format);
    if (rows.length > 0) {
      const formatMap = {};
      for (const row of rows) {
        const key = normalizeName(frontFaceName(row.name));
        if (!key) continue;

        const rating = {
          gihWr:
            typeof row.ever_drawn_win_rate === "number"
              ? Number(row.ever_drawn_win_rate.toFixed(6))
              : null,
          gihN: row.ever_drawn_game_count ?? 0,
          alsa:
            typeof row.avg_seen === "number"
              ? Number(row.avg_seen.toFixed(4))
              : null,
          seenN: row.seen_count ?? 0,
          ohWr:
            typeof row.opening_hand_win_rate === "number"
              ? Number(row.opening_hand_win_rate.toFixed(6))
              : null,
          iwd:
            typeof row.drawn_improvement_win_rate === "number"
              ? Number(row.drawn_improvement_win_rate.toFixed(6))
              : null,
        };
        formatMap[key] = rating;

        if (!all17CardsByKey.has(key)) {
          all17CardsByKey.set(key, {
            key,
            name: row.name,
            mtgaId: typeof row.mtga_id === "number" ? row.mtga_id : undefined,
            color: row.color || "",
            rarity: (row.rarity || "common").toLowerCase(),
            types: Array.isArray(row.types) ? row.types : [],
            imageUrl: row.url || "",
            backImageUrl: row.url_back || undefined,
            isBasicLand: isBasicLandName(row.name),
            inPacks: false,
          });
        }
        if (typeof row.mtga_id === "number") {
          mtgaIdToKey.set(row.mtga_id, key);
        }
        fullNameToKey.set(normalizeName(row.name), key);
        frontNameToKey.set(key, key);
      }
      ratingsByFormat[format] = formatMap;
    }
    await sleep(220);
  }

  const availableFormats = Object.keys(ratingsByFormat);
  const nowIso = new Date().toISOString();

  // Guard against transient 17Lands empty responses wiping valid cached data
  if (availableFormats.length === 0 && existingSet?.meta?.hasData) {
    log(`  WARNING: 17Lands returned empty data for ${code}; preserving existing cached dataset.`);
    return existingSet;
  }

  // Fast path: reuse existing MTGJSON collation when refreshing winrates on an already-collated set
  if (
    existingSet &&
    !refreshCollation &&
    existingSet.meta?.collationSource === "mtgjson" &&
    existingSet.booster?.boosters?.length > 0 &&
    Object.keys(existingSet.printings || {}).length > 0
  ) {
    log(`  Reusing cached MTGJSON collation for ${code}; refreshed 17Lands stats.`);
    // Merge any new cards from 17Lands if they appeared
    const mergedCards = { ...existingSet.cards };
    for (const [key, card] of all17CardsByKey.entries()) {
      if (!mergedCards[key]) {
        mergedCards[key] = card;
      }
    }
    return {
      meta: {
        ...existingSet.meta,
        ...setInfo,
        formats: availableFormats.length > 0 ? availableFormats : setInfo.formats,
        hasData: availableFormats.length > 0,
        updatedAt: nowIso,
      },
      ratings: ratingsByFormat,
      cards: mergedCards,
      printings: existingSet.printings,
      booster: existingSet.booster,
    };
  }

  // 2. Fetch MTGJSON v5 for exact booster collation & alt arts
  const mainUpper = scryfallCode.toUpperCase();
  const loadMtgjsonSet = async (setCodeUpper) => {
    if (mtgjsonCache.has(setCodeUpper)) return mtgjsonCache.get(setCodeUpper);
    log(`  Fetching MTGJSON v5/${setCodeUpper}.json...`);
    const res = await fetchJson(
      `https://mtgjson.com/api/v5/${encodeURIComponent(setCodeUpper)}.json`
    );
    const val = res.ok && res.data?.data ? res.data.data : null;
    mtgjsonCache.set(setCodeUpper, val);
    return val;
  };

  const mainMtgjson = await loadMtgjsonSet(mainUpper);
  const boosterObj = mainMtgjson?.booster || {};
  const boosterType = boosterObj.play
    ? "play"
    : boosterObj.draft
      ? "draft"
      : boosterObj.default
        ? "default"
        : null;
  const rawBooster = boosterType ? boosterObj[boosterType] : null;

  const cardsMap = Object.fromEntries(all17CardsByKey.entries());

  if (rawBooster && rawBooster.boosters?.length > 0 && rawBooster.sheets) {
    const sourceSetCodes = Array.isArray(rawBooster.sourceSetCodes)
      ? rawBooster.sourceSetCodes.map((s) => String(s).toUpperCase())
      : [mainUpper];

    // Collect all UUIDs referenced in booster sheets
    const neededUuids = new Set();
    for (const sheet of Object.values(rawBooster.sheets)) {
      for (const uuid of Object.keys(sheet.cards || {})) {
        neededUuids.add(uuid);
      }
    }

    // Index MTGJSON cards from main set, then load companion sourceSetCodes as needed
    const uuidToMtgjsonCard = new Map();
    const indexMtgjsonCards = (setData) => {
      if (!setData?.cards) return;
      for (const c of setData.cards) {
        if (neededUuids.has(c.uuid) && !uuidToMtgjsonCard.has(c.uuid)) {
          uuidToMtgjsonCard.set(c.uuid, c);
        }
      }
    };
    indexMtgjsonCards(mainMtgjson);

    for (const extraCode of sourceSetCodes) {
      if (extraCode === mainUpper) continue;
      if (uuidToMtgjsonCard.size >= neededUuids.size) break;
      const extraData = await loadMtgjsonSet(extraCode);
      indexMtgjsonCards(extraData);
    }

    // Build printings map and link every printing to canonical cardKey + 17Lands ratings
    const printings = {};
    const packCardKeys = new Set();

    for (const [uuid, mc] of uuidToMtgjsonCard.entries()) {
      const mtgaIdNum = mc.identifiers?.mtgArenaId
        ? Number(mc.identifiers.mtgArenaId)
        : undefined;
      const mcFullNorm = normalizeName(mc.name);
      const mcFaceNorm = normalizeName(mc.faceName || frontFaceName(mc.name));

      // Resolve canonical cardKey matching 17Lands
      let cardKey =
        (mtgaIdNum && mtgaIdToKey.get(mtgaIdNum)) ||
        fullNameToKey.get(mcFullNorm) ||
        frontNameToKey.get(mcFaceNorm) ||
        mcFaceNorm;

      const sfId = mc.identifiers?.scryfallId || "";
      const isDfc =
        DFC_LAYOUTS.has(mc.layout) || Boolean(cardsMap[cardKey]?.backImageUrl);
      const frontImg =
        (sfId ? scryfallImageUrl(sfId, "front") : "") ||
        cardsMap[cardKey]?.imageUrl ||
        "";
      const backImg = isDfc
        ? (sfId ? scryfallImageUrl(sfId, "back") : "") ||
          cardsMap[cardKey]?.backImageUrl
        : undefined;

      const basicLand =
        isBasicLandName(mc.name) ||
        (Array.isArray(mc.supertypes) &&
          mc.supertypes.includes("Basic") &&
          Array.isArray(mc.types) &&
          mc.types.includes("Land"));

      const displayName =
        DFC_LAYOUTS.has(mc.layout) || mc.layout === "adventure" || mc.layout === "omen"
          ? mc.faceName || frontFaceName(mc.name)
          : mc.name;

      const treatment = detectTreatment(mc, mainUpper);
      const colorIdentity = Array.isArray(mc.colorIdentity)
        ? mc.colorIdentity
        : Array.isArray(mc.colors)
          ? mc.colors
          : [];
      const manaValue =
        typeof mc.manaValue === "number"
          ? mc.manaValue
          : typeof mc.convertedManaCost === "number"
            ? mc.convertedManaCost
            : 0;
      const types = Array.isArray(mc.types) ? mc.types : [];

      printings[uuid] = {
        uuid,
        cardKey,
        name: displayName,
        setCode: (mc.setCode || mainUpper).toUpperCase(),
        number: String(mc.number || ""),
        rarity: (mc.rarity || "common").toLowerCase(),
        colors: Array.isArray(mc.colors) ? mc.colors : [],
        colorIdentity,
        manaValue,
        types,
        isBasicLand: basicLand,
        imageUrl: frontImg,
        ...(backImg ? { backImageUrl: backImg } : {}),
        ...(treatment ? { treatment } : {}),
      };

      packCardKeys.add(cardKey);

      // Ensure canonical card entry exists & uses high-res Scryfall default printing art
      if (!cardsMap[cardKey]) {
        cardsMap[cardKey] = {
          key: cardKey,
          name: displayName,
          mtgaId: mtgaIdNum,
          color: Array.isArray(mc.colors) ? mc.colors.join("") : "",
          colorIdentity,
          rarity: (mc.rarity || "common").toLowerCase(),
          types,
          manaValue,
          imageUrl: frontImg,
          ...(backImg ? { backImageUrl: backImg } : {}),
          isBasicLand: basicLand,
          inPacks: true,
        };
      } else {
        cardsMap[cardKey].inPacks = true;
        cardsMap[cardKey].isBasicLand = cardsMap[cardKey].isBasicLand || basicLand;
        cardsMap[cardKey].manaValue = manaValue;
        if (types.length > 0) {
          cardsMap[cardKey].types = types;
        }
        if (!cardsMap[cardKey].colorIdentity || cardsMap[cardKey].colorIdentity.length === 0) {
          cardsMap[cardKey].colorIdentity = colorIdentity;
        }
        // Prefer standard main-set Scryfall image over 17Lands webp when available
        if (sfId && !treatment && (mc.setCode || "").toUpperCase() === mainUpper) {
          cardsMap[cardKey].imageUrl = frontImg;
          if (backImg) cardsMap[cardKey].backImageUrl = backImg;
        } else if (sfId && !cardsMap[cardKey].imageUrl.includes("cards.scryfall.io")) {
          cardsMap[cardKey].imageUrl = frontImg;
          if (backImg && !cardsMap[cardKey].backImageUrl) {
            cardsMap[cardKey].backImageUrl = backImg;
          }
        }
      }
    }

    // Build clean booster sheets keeping only resolved printings
    const cleanSheets = {};
    for (const [sheetName, sheet] of Object.entries(rawBooster.sheets)) {
      const cleanCards = {};
      let weightSum = 0;
      for (const [uuid, weight] of Object.entries(sheet.cards || {})) {
        if (printings[uuid] && weight > 0) {
          cleanCards[uuid] = weight;
          weightSum += weight;
        }
      }
      if (weightSum > 0) {
        cleanSheets[sheetName] = {
          foil: Boolean(sheet.foil),
          ...(sheet.balanceColors ? { balanceColors: true } : {}),
          ...(sheet.allowDuplicates ? { allowDuplicates: true } : {}),
          totalWeight: weightSum,
          cards: cleanCards,
        };
      }
    }

    const cleanBoosters = rawBooster.boosters
      .map((b) => {
        const cleanContents = {};
        for (const [sName, cnt] of Object.entries(b.contents || {})) {
          if (cleanSheets[sName] && cnt > 0) {
            cleanContents[sName] = cnt;
          }
        }
        return { weight: b.weight, contents: cleanContents };
      })
      .filter((b) => b.weight > 0 && Object.keys(b.contents).length > 0);

    if (cleanBoosters.length > 0) {
      const totalBoosterWeight = cleanBoosters.reduce((s, b) => s + b.weight, 0);
      return {
        meta: {
          ...setInfo,
          formats: availableFormats.length > 0 ? availableFormats : setInfo.formats,
          hasData: availableFormats.length > 0,
          collationSource: "mtgjson",
          boosterType,
          sourceSetCodes,
          updatedAt: nowIso,
        },
        ratings: ratingsByFormat,
        cards: cardsMap,
        printings,
        booster: {
          source: "mtgjson",
          boosterType,
          totalWeight: totalBoosterWeight,
          boosters: cleanBoosters,
          sheets: cleanSheets,
        },
      };
    }
  }

  // 3. Fallback when MTGJSON doesn't have this set / booster config yet:
  // Enrich with Scryfall /cards/collection + standard Play Booster collation
  log(`  MTGJSON booster missing for ${code}; using Scryfall + standard Play Booster fallback.`);
  const sfLookup = await fetchScryfallFallbackCards(
    Object.values(cardsMap),
    scryfallCode,
    log
  );

  for (const card of Object.values(cardsMap)) {
    const sf =
      sfLookup.get(normalizeName(card.name)) || sfLookup.get(card.key);
    if (sf) {
      const frontUri =
        sf.image_uris?.normal ||
        sf.card_faces?.[0]?.image_uris?.normal ||
        scryfallImageUrl(sf.id, "front");
      const backUri = sf.card_faces?.[1]?.image_uris?.normal;
      if (frontUri) card.imageUrl = frontUri;
      if (backUri) card.backImageUrl = backUri;
      if (Array.isArray(sf.colors) && sf.colors.length > 0 && !card.color) {
        card.color = sf.colors.join("");
      }
      if (Array.isArray(sf.color_identity)) {
        card.colorIdentity = sf.color_identity;
      }
      if (sf.rarity) card.rarity = sf.rarity.toLowerCase();
      card.manaValue = typeof sf.cmc === "number" ? sf.cmc : 0;
      const parsedTypes = parseScryfallTypes(
        sf.type_line || sf.card_faces?.[0]?.type_line
      );
      if (
        parsedTypes.length > 0 &&
        (!Array.isArray(card.types) ||
          card.types.length === 0 ||
          card.types.some((t) => !MTG_CARD_TYPES.has(t)))
      ) {
        card.types = parsedTypes;
      }
    }
  }

  const fallback = buildFallbackBooster(cardsMap, scryfallCode);

  return {
    meta: {
      ...setInfo,
      formats: availableFormats.length > 0 ? availableFormats : setInfo.formats,
      hasData: availableFormats.length > 0,
      collationSource: "fallback",
      boosterType: "fallback",
      sourceSetCodes: fallback.sourceSetCodes,
      updatedAt: nowIso,
    },
    ratings: ratingsByFormat,
    cards: cardsMap,
    printings: fallback.printings,
    booster: fallback.booster,
  };
}

async function readJsonSafe(filePath) {
  try {
    const raw = await fs.readFile(filePath, "utf-8");
    return JSON.parse(raw);
  } catch {
    return null;
  }
}

async function readRemoteJsonSafe(url) {
  if (!url) return null;
  try {
    const res = await fetch(url);
    if (!res.ok) return null;
    return await res.json();
  } catch {
    return null;
  }
}

/**
 * Main orchestrated pull:
 * - mode === 'initial': pulls ALL eligible Standard paper sets on 17Lands.
 * - mode === 'incremental': updates catalog, pulls any brand-new uncached sets,
 *   and refreshes the past 2 sets (plus auto-upgrades any fallback collation if MTGJSON is ready).
 * - onlySets: optional array of specific set codes to pull on-demand.
 * - writeToDisk: true locally & in GitHub Actions; false on read-only Vercel serverless!
 * - remoteDataBaseUrl: optional GitHub Pages /data base URL used as baseline cache when local disk has no data (e.g. Vercel).
 *
 * @param {{
 *   dataDir?: string,
 *   remoteDataBaseUrl?: string,
 *   mode?: 'incremental' | 'initial',
 *   onlySets?: string[] | null,
 *   writeToDisk?: boolean,
 *   log?: (msg: string) => void
 * }} [options]
 */
export async function runDataPull({
  dataDir = "",
  remoteDataBaseUrl = "",
  mode = "incremental",
  onlySets = null,
  writeToDisk = true,
  log = console.log,
} = {}) {
  const setsDir = dataDir ? path.join(dataDir, "sets") : null;
  if (writeToDisk && setsDir) {
    await fs.mkdir(setsDir, { recursive: true });
  }

  const remoteBase = remoteDataBaseUrl ? remoteDataBaseUrl.replace(/\/+$/, "") : "";

  const existingCatalog =
    (dataDir ? await readJsonSafe(path.join(dataDir, "catalog.json")) : null) ||
    (remoteBase ? await readRemoteJsonSafe(`${remoteBase}/catalog.json`) : null);
  const existingByCode = new Map(
    (existingCatalog?.sets || []).map((s) => [s.code.toUpperCase(), s])
  );

  const eligible = await fetchEligibleSets(log);
  log(`Discovered ${eligible.length} Standard paper sets on 17Lands.`);

  // Decide which sets to pull right now
  let setsToPull = [];
  if (Array.isArray(onlySets) && onlySets.length > 0) {
    const want = new Set(onlySets.map((s) => s.toUpperCase()));
    setsToPull = eligible.filter((s) => want.has(s.code.toUpperCase()));
  } else if (mode === "initial" || !existingCatalog) {
    // On read-only serverless (e.g. Vercel without a remote baseline yet), cap to past 2 sets
    // so the live API route never times out; full initial backfill runs via GitHub Actions / CLI.
    setsToPull = !writeToDisk && mode !== "initial" ? eligible.slice(0, 2) : eligible;
  } else {
    // Incremental 12-hour / latest pull:
    // 1. Always refresh the past 2 sets
    const top2 = eligible.slice(0, 2);
    const chosen = new Map(top2.map((s) => [s.code.toUpperCase(), s]));

    // 2. Pull any missing sets (newly released, missing data, missing local file, or still on fallback collation)
    for (const s of eligible) {
      const upper = s.code.toUpperCase();
      const prev = existingByCode.get(upper);
      let fileMissing = false;
      if (writeToDisk && setsDir) {
        try {
          await fs.access(path.join(setsDir, `${upper}.json`));
        } catch {
          fileMissing = true;
        }
      }
      const hasNewFormat = s.formats.some(
        (f) => !(prev?.formats || []).includes(f)
      );
      if (
        !prev ||
        !prev.hasData ||
        prev.collationSource === "fallback" ||
        hasNewFormat ||
        fileMissing
      ) {
        chosen.set(upper, s);
      }
    }
    setsToPull = [...chosen.values()];
  }

  const mtgjsonCache = new Map();
  const pulledDatasets = {};
  const newlyDetected = [];
  const updatedCodes = [];

  for (let i = 0; i < setsToPull.length; i++) {
    const setInfo = setsToPull[i];
    const upper = setInfo.code.toUpperCase();
    const prevCatalogEntry = existingByCode.get(upper);
    if (!prevCatalogEntry) newlyDetected.push(setInfo.code);

    const setFilePath = setsDir ? path.join(setsDir, `${upper}.json`) : null;
    const existingSet =
      (setFilePath ? await readJsonSafe(setFilePath) : null) ||
      (remoteBase ? await readRemoteJsonSafe(`${remoteBase}/sets/${encodeURIComponent(upper)}.json`) : null);
    const shouldRefreshCollation =
      !existingSet || existingSet.meta?.collationSource !== "mtgjson";

    log(
      `[${i + 1}/${setsToPull.length}] Pulling ${setInfo.code} (${setInfo.name})...`
    );
    try {
      const dataset = await pullSingleSet(setInfo, {
        existingSet,
        refreshCollation: shouldRefreshCollation,
        mtgjsonCache,
        log,
      });
      pulledDatasets[upper] = dataset;
      updatedCodes.push(setInfo.code);

      if (writeToDisk && setFilePath) {
        await fs.writeFile(setFilePath, JSON.stringify(dataset));
      }
    } catch (err) {
      log(`  ERROR pulling ${setInfo.code}: ${err.message}`);
    }
  }

  // Build updated catalog merging freshly pulled sets + previously cached sets
  const nowIso = new Date().toISOString();
  const catalogSets = [];

  for (const setInfo of eligible) {
    const upper = setInfo.code.toUpperCase();
    const pulled = pulledDatasets[upper];
    const prev = existingByCode.get(upper);

    if (pulled) {
      catalogSets.push({
        code: pulled.meta.code,
        scryfallCode: pulled.meta.scryfallCode,
        name: pulled.meta.name,
        releasedAt: pulled.meta.releasedAt,
        releaseYear: pulled.meta.releaseYear,
        iconSvgUri: pulled.meta.iconSvgUri,
        formats: pulled.meta.formats,
        hasData: pulled.meta.hasData,
        collationSource: pulled.meta.collationSource,
        updatedAt: pulled.meta.updatedAt,
      });
    } else if (prev) {
      catalogSets.push({
        ...prev,
        // Keep latest Scryfall metadata (name/icon/formats) fresh even when set JSON wasn't re-pulled
        name: setInfo.name,
        iconSvgUri: setInfo.iconSvgUri,
        releasedAt: setInfo.releasedAt,
        releaseYear: setInfo.releaseYear,
        formats: prev.formats?.length ? prev.formats : setInfo.formats,
      });
    } else {
      catalogSets.push({
        ...setInfo,
        hasData: false,
        collationSource: "none",
        updatedAt: null,
      });
    }
  }

  const catalog = {
    version: 1,
    lastPullAt: nowIso,
    sets: catalogSets,
  };

  if (writeToDisk && dataDir) {
    await fs.writeFile(
      path.join(dataDir, "catalog.json"),
      JSON.stringify(catalog, null, 2)
    );
  }

  return {
    catalog,
    pulledDatasets,
    updatedCodes,
    newlyDetected,
  };
}
