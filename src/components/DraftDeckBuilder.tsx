"use client";

import React, {
  useCallback,
  useEffect,
  useMemo,
  useRef,
  useState,
} from "react";
import {
  ChevronDown,
  ChevronLeft,
  ChevronRight,
  ChevronUp,
  FlipHorizontal2,
  Layers,
  Plus,
} from "lucide-react";
import {
  getCardManaValue,
  getColumnAverageMv,
  getDeckStats,
  isCreatureCard,
  isLandCard,
  moveCardFromSideboardToDeck,
  moveCardToColumn,
  moveCardToNewColumn,
  moveCardToSideboard,
  type DeckColumn,
  type DraftDeckState,
} from "@/lib/deckBuilder";
import type { PackCard, SetDataset } from "@/lib/types";

export interface DraftDeckBuilderProps {
  deckState: DraftDeckState;
  dataset: SetDataset;
  onDeckStateChange: React.Dispatch<React.SetStateAction<DraftDeckState>>;
}

type CurveBucketKey = "0" | "1" | "2" | "3" | "4" | "5" | "6+";

const CURVE_BUCKETS: CurveBucketKey[] = ["0", "1", "2", "3", "4", "5", "6+"];

type DropTarget =
  | { kind: "column"; columnId: string; insertIndex: number }
  | { kind: "between-columns"; insertIndex: number }
  | { kind: "sideboard"; insertIndex: number }
  | null;

interface HoveredPreview {
  card: PackCard;
  zone: "main" | "sideboard";
  rect: DOMRect;
}

const DEFAULT_CARD_WIDTH = 180;
const CARD_FRAME_CHROME_PX = 10; // 1px border * 2 + 4px (p-1) * 2 = 10px, matching DraftSimView
const CARD_ASPECT_RATIO = 680 / 488;
const DND_MIME = "application/x-mtg-deck-card";

function computeInsertIndex(
  clientY: number,
  stackRect: DOMRect,
  cardCount: number,
  peekPx: number,
  cardHeight: number
): number {
  if (cardCount === 0) return 0;
  const relY = clientY - stackRect.top;
  if (relY < peekPx * 0.5) return 0;

  const bottomCardTop = (cardCount - 1) * peekPx;
  if (relY < bottomCardTop) {
    return Math.min(cardCount, Math.max(0, Math.round(relY / peekPx)));
  }

  if (relY < bottomCardTop + cardHeight * 0.35) {
    return cardCount - 1;
  }
  return cardCount;
}

function getCardTypeLabel(card: PackCard): string {
  if (isLandCard(card)) return "Land";
  if (isCreatureCard(card)) return "Creature";
  if (Array.isArray(card.types) && card.types.length > 0) {
    const front = card.types[0]
      .split("//")[0]
      .split(/\s*[—–]\s*|\s+-\s+/)[0]
      .trim();
    if (front) return front;
  }
  return "Spell";
}

export function DraftDeckBuilder({
  deckState,
  dataset,
  onDeckStateChange,
}: DraftDeckBuilderProps) {
  const stats = useMemo(() => getDeckStats(deckState), [deckState]);
  const totalCards = stats.mainCount + stats.sideboardCount;
  const hasCards = totalCards > 0;

  // Collapsed by default (including summary information)
  const [isOpen, setIsOpen] = useState(false);
  const [isSideboardOpen, setIsSideboardOpen] = useState(false);
  const [cardWidth, setCardWidth] = useState<number>(DEFAULT_CARD_WIDTH);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [draggedCardId, setDraggedCardId] = useState<string | null>(null);
  const [dropTarget, setDropTarget] = useState<DropTarget>(null);
  const [hoveredPreview, setHoveredPreview] = useState<HoveredPreview | null>(
    null
  );

  const trackProbeRef = useRef<HTMLDivElement | null>(null);
  const draggedCardIdRef = useRef<string | null>(null);
  const lastDraggedCardIdRef = useRef<string | null>(null);
  const lastDragEndRef = useRef<number>(0);

  // Reset transient drag/hover state when deck clears (stay collapsed by default)
  useEffect(() => {
    if (!hasCards) {
      setHoveredPreview(null);
      setDraggedCardId(null);
      setDropTarget(null);
      draggedCardIdRef.current = null;
    }
  }, [hasCards]);

  // Pixel-for-pixel synchronization with DraftSimView's pack grid track width
  useEffect(() => {
    const probeEl = trackProbeRef.current;
    if (!probeEl) return;

    const measure = () => {
      const rect = probeEl.getBoundingClientRect();
      if (rect.width > 40) {
        setCardWidth((prev) =>
          Math.abs(prev - rect.width) > 0.25 ? rect.width : prev
        );
      }
    };

    measure();

    const ro = new ResizeObserver(() => {
      measure();
    });
    ro.observe(probeEl);
    if (probeEl.parentElement) {
      ro.observe(probeEl.parentElement);
    }
    window.addEventListener("resize", measure);

    return () => {
      ro.disconnect();
      window.removeEventListener("resize", measure);
    };
  }, []);

  // Dismiss floating preview on window scroll so it never drifts away from its card
  useEffect(() => {
    if (!hoveredPreview) return;
    const clear = () => setHoveredPreview(null);
    window.addEventListener("scroll", clear, { passive: true, capture: true });
    return () =>
      window.removeEventListener("scroll", clear, { capture: true });
  }, [hoveredPreview]);

  const cardHeight = useMemo(() => {
    const innerImgWidth = Math.max(40, cardWidth - CARD_FRAME_CHROME_PX);
    return innerImgWidth * CARD_ASPECT_RATIO + CARD_FRAME_CHROME_PX;
  }, [cardWidth]);

  // ~13.5% of card height reveals the exact MTG title bar (~34px on 1440px desktop)
  const peekPx = useMemo(
    () => Math.round(Math.max(24, Math.min(38, cardHeight * 0.135))),
    [cardHeight]
  );

  const maxCurveCount = useMemo(() => {
    let max = 0;
    for (const bucket of CURVE_BUCKETS) {
      const count = stats.curve[bucket] ?? 0;
      if (count > max) max = count;
    }
    return Math.max(1, max);
  }, [stats.curve]);

  const spellCount = stats.creatureCount + stats.nonCreatureSpellCount;
  const formattedAvgMv =
    typeof stats.averageMv === "number" &&
    Number.isFinite(stats.averageMv) &&
    spellCount > 0
      ? stats.averageMv.toFixed(2)
      : "—";

  const readDraggedId = useCallback((e: React.DragEvent): string | null => {
    const fromData =
      e.dataTransfer.getData(DND_MIME) || e.dataTransfer.getData("text/plain");
    return fromData || draggedCardIdRef.current;
  }, []);

  const clearDragState = useCallback(() => {
    lastDraggedCardIdRef.current = draggedCardIdRef.current;
    draggedCardIdRef.current = null;
    setDraggedCardId(null);
    setDropTarget(null);
    lastDragEndRef.current = Date.now();
  }, []);

  const handleCardDragStart = useCallback(
    (e: React.DragEvent, card: PackCard) => {
      draggedCardIdRef.current = card.instanceId;
      setDraggedCardId(card.instanceId);
      setHoveredPreview(null);
      e.dataTransfer.effectAllowed = "move";
      e.dataTransfer.setData(DND_MIME, card.instanceId);
      e.dataTransfer.setData("text/plain", card.instanceId);
    },
    []
  );

  const handleCardDragEnd = useCallback(() => {
    clearDragState();
  }, [clearDragState]);

  const handleCardQuickMove = useCallback(
    (card: PackCard, zone: "main" | "sideboard") => {
      if (
        lastDraggedCardIdRef.current === card.instanceId &&
        Date.now() - lastDragEndRef.current < 150
      ) {
        return;
      }
      setHoveredPreview(null);
      if (zone === "main") {
        onDeckStateChange((prev) => moveCardToSideboard(prev, card.instanceId));
      } else {
        onDeckStateChange((prev) =>
          moveCardFromSideboardToDeck(prev, card.instanceId, 6)
        );
      }
    },
    [onDeckStateChange]
  );

  const handleColumnDragOver = useCallback(
    (e: React.DragEvent, col: DeckColumn) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const stackEl = e.currentTarget.querySelector(
        "[data-stack-container]"
      ) as HTMLElement | null;
      const insertIndex = stackEl
        ? computeInsertIndex(
            e.clientY,
            stackEl.getBoundingClientRect(),
            col.cards.length,
            peekPx,
            cardHeight
          )
        : col.cards.length;

      setDropTarget((prev) =>
        prev &&
        prev.kind === "column" &&
        prev.columnId === col.id &&
        prev.insertIndex === insertIndex
          ? prev
          : { kind: "column", columnId: col.id, insertIndex }
      );
    },
    [peekPx, cardHeight]
  );

  const handleColumnDrop = useCallback(
    (e: React.DragEvent, col: DeckColumn) => {
      e.preventDefault();
      e.stopPropagation();
      const instanceId = readDraggedId(e);
      const stackEl = e.currentTarget.querySelector(
        "[data-stack-container]"
      ) as HTMLElement | null;
      const insertIndex = stackEl
        ? computeInsertIndex(
            e.clientY,
            stackEl.getBoundingClientRect(),
            col.cards.length,
            peekPx,
            cardHeight
          )
        : col.cards.length;

      clearDragState();
      if (!instanceId) return;

      onDeckStateChange((prev) => {
        const targetCol = prev.columns.find((c) => c.id === col.id);
        let adjustedIndex = insertIndex;
        if (targetCol) {
          const existingIdx = targetCol.cards.findIndex(
            (c) => c.instanceId === instanceId
          );
          if (existingIdx !== -1 && existingIdx < adjustedIndex) {
            adjustedIndex -= 1;
          }
        }
        return moveCardToColumn(prev, instanceId, col.id, adjustedIndex);
      });
    },
    [readDraggedId, peekPx, cardHeight, clearDragState, onDeckStateChange]
  );

  const handleBetweenColumnsDragOver = useCallback(
    (e: React.DragEvent, insertIndex: number) => {
      e.preventDefault();
      e.stopPropagation();
      e.dataTransfer.dropEffect = "move";
      setDropTarget((prev) =>
        prev &&
        prev.kind === "between-columns" &&
        prev.insertIndex === insertIndex
          ? prev
          : { kind: "between-columns", insertIndex }
      );
    },
    []
  );

  const handleBetweenColumnsDrop = useCallback(
    (e: React.DragEvent, insertIndex: number) => {
      e.preventDefault();
      e.stopPropagation();
      const instanceId = readDraggedId(e);
      clearDragState();
      if (!instanceId) return;
      onDeckStateChange((prev) =>
        moveCardToNewColumn(prev, instanceId, insertIndex)
      );
    },
    [readDraggedId, clearDragState, onDeckStateChange]
  );

  const handleSideboardDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const stackEl = e.currentTarget.querySelector(
        "[data-stack-container]"
      ) as HTMLElement | null;
      const insertIndex = stackEl
        ? computeInsertIndex(
            e.clientY,
            stackEl.getBoundingClientRect(),
            deckState.sideboard.length,
            peekPx,
            cardHeight
          )
        : deckState.sideboard.length;

      setDropTarget((prev) =>
        prev && prev.kind === "sideboard" && prev.insertIndex === insertIndex
          ? prev
          : { kind: "sideboard", insertIndex }
      );
    },
    [deckState.sideboard.length, peekPx, cardHeight]
  );

  const handleSideboardDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const instanceId = readDraggedId(e);
      const stackEl = e.currentTarget.querySelector(
        "[data-stack-container]"
      ) as HTMLElement | null;
      const insertIndex = stackEl
        ? computeInsertIndex(
            e.clientY,
            stackEl.getBoundingClientRect(),
            deckState.sideboard.length,
            peekPx,
            cardHeight
          )
        : deckState.sideboard.length;

      clearDragState();
      if (!instanceId) return;

      onDeckStateChange((prev) => {
        let adjustedIndex = insertIndex;
        const existingIdx = prev.sideboard.findIndex(
          (c) => c.instanceId === instanceId
        );
        if (existingIdx !== -1 && existingIdx < adjustedIndex) {
          adjustedIndex -= 1;
        }
        return moveCardToSideboard(prev, instanceId, adjustedIndex);
      });
    },
    [
      readDraggedId,
      deckState.sideboard.length,
      peekPx,
      cardHeight,
      clearDragState,
      onDeckStateChange,
    ]
  );

  const handleSideboardBarDragOver = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.dataTransfer.dropEffect = "move";
      const insertIndex = deckState.sideboard.length;
      setDropTarget((prev) =>
        prev && prev.kind === "sideboard" && prev.insertIndex === insertIndex
          ? prev
          : { kind: "sideboard", insertIndex }
      );
    },
    [deckState.sideboard.length]
  );

  const handleSideboardBarDrop = useCallback(
    (e: React.DragEvent) => {
      e.preventDefault();
      e.stopPropagation();
      const instanceId = readDraggedId(e);
      clearDragState();
      if (!instanceId) return;
      onDeckStateChange((prev) => moveCardToSideboard(prev, instanceId));
    },
    [readDraggedId, clearDragState, onDeckStateChange]
  );

  const renderCardStack = (
    cards: PackCard[],
    zone: "main" | "sideboard",
    dropInsertIndex: number | null,
    emptyPrompt: string
  ) => {
    if (cards.length === 0) {
      const active = dropInsertIndex !== null;
      return (
        <div
          data-stack-container
          style={{ height: `${Math.ceil(cardHeight)}px` }}
          className={[
            "flex flex-col items-center justify-center rounded-xl border-2 border-dashed px-3 text-center transition-colors",
            active
              ? "border-[#2F71E3] bg-[#2F71E3]/12 text-[#245EC4] dark:text-[#6EA0F7]"
              : "border-[var(--border-strong)]/70 bg-[var(--surface-muted)]/35 text-[var(--text-muted)]",
          ].join(" ")}
        >
          <span className="text-[11px] font-semibold leading-snug">
            {emptyPrompt}
          </span>
        </div>
      );
    }

    const stackHeight = (cards.length - 1) * peekPx + Math.ceil(cardHeight);
    let indicatorTop: number | null = null;
    if (dropInsertIndex !== null) {
      if (dropInsertIndex <= 0) {
        indicatorTop = -3;
      } else if (dropInsertIndex < cards.length) {
        indicatorTop = dropInsertIndex * peekPx - 2;
      } else {
        indicatorTop = stackHeight - 2;
      }
    }

    return (
      <div
        data-stack-container
        className="relative w-full"
        style={{ height: `${stackHeight}px` }}
      >
        {cards.map((card, idx) => {
          const isTucked = idx < cards.length - 1;
          const isFlipped = Boolean(flippedIds[card.instanceId]);
          const imgSrc =
            isFlipped && card.backImageUrl ? card.backImageUrl : card.imageUrl;
          const isBeingDragged = draggedCardId === card.instanceId;
          const mv = getCardManaValue(card);

          return (
            <div
              key={card.instanceId}
              data-testid="deck-card"
              data-zone={zone}
              data-card-id={card.instanceId}
              data-card-name={card.name}
              data-mv={mv}
              role="button"
              tabIndex={0}
              draggable={true}
              onDragStart={(e) => handleCardDragStart(e, card)}
              onDragEnd={handleCardDragEnd}
              onClick={() => handleCardQuickMove(card, zone)}
              onKeyDown={(e) => {
                if (e.key === "Enter" || e.key === " ") {
                  e.preventDefault();
                  e.stopPropagation();
                  handleCardQuickMove(card, zone);
                }
              }}
              onMouseEnter={(e) => {
                if (draggedCardIdRef.current || !isTucked) return;
                setHoveredPreview({
                  card,
                  zone,
                  rect: e.currentTarget.getBoundingClientRect(),
                });
              }}
              onMouseLeave={() => {
                setHoveredPreview((prev) =>
                  prev?.card.instanceId === card.instanceId ? null : prev
                );
              }}
              title={`${card.name} (MV ${mv}) — Drag to rearrange or click to move to ${
                zone === "main" ? "Sideboard" : "Main Deck"
              }`}
              style={{
                top: `${idx * peekPx}px`,
                zIndex: idx + 1,
              }}
              className={[
                "group absolute inset-x-0 flex flex-col overflow-hidden rounded-xl border bg-[var(--surface-muted)] p-1 transition-[border-color,box-shadow,opacity] duration-150 select-none cursor-grab active:cursor-grabbing",
                idx > 0 ? "shadow-md shadow-black/25" : "shadow-xs",
                isBeingDragged
                  ? "opacity-40 border-[#2F71E3] ring-2 ring-[#2F71E3]/50"
                  : "border-[var(--border)] hover:border-[#2F71E3] hover:shadow-lg",
              ].join(" ")}
            >
              <div
                className={[
                  "relative overflow-hidden rounded-[4.8%/3.4%] bg-stone-900",
                  card.foil ? "foil-shimmer" : "",
                ].join(" ")}
              >
                <img
                  src={imgSrc}
                  alt={card.name}
                  className="aspect-[488/680] w-full object-cover"
                  loading="lazy"
                  draggable={false}
                  onError={(e) => {
                    const img = e.currentTarget;
                    if (img.dataset.retried) return;
                    img.dataset.retried = "1";
                    const fallback = dataset.cards[card.cardKey]?.imageUrl;
                    if (fallback && fallback !== img.src) {
                      img.src = fallback;
                    } else {
                      setTimeout(() => {
                        img.src = `${imgSrc}${
                          imgSrc.includes("?") ? "&" : "?"
                        }r=1`;
                      }, 700);
                    }
                  }}
                />

                {/* Subtle Top-Left Foil & Alt-Art Treatment Badges */}
                {(card.foil || (!isTucked && card.treatment)) && (
                  <div className="pointer-events-none absolute top-1 left-1 z-10 flex flex-wrap gap-1">
                    {card.foil && (
                      <span className="rounded bg-gradient-to-r from-[#2F71E3] via-cyan-300 to-fuchsia-400 px-1 py-[1px] text-[8px] font-black uppercase tracking-wider text-stone-950 shadow">
                        Foil
                      </span>
                    )}
                    {!isTucked && card.treatment && (
                      <span className="rounded bg-black/80 px-1 py-[1px] text-[8px] font-semibold text-white backdrop-blur-xs shadow">
                        {card.treatment}
                      </span>
                    )}
                  </div>
                )}

                {/* Flip button for double-faced cards */}
                {card.backImageUrl && (
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      setFlippedIds((prev) => ({
                        ...prev,
                        [card.instanceId]: !prev[card.instanceId],
                      }));
                    }}
                    className={[
                      "absolute top-1.5 right-1.5 z-20 inline-flex items-center rounded-full bg-black/75 p-1 text-white backdrop-blur-xs transition-opacity hover:bg-black cursor-pointer",
                      isTucked
                        ? "opacity-0 group-hover:opacity-100"
                        : "opacity-90 hover:opacity-100",
                    ].join(" ")}
                    title="Flip card"
                    aria-label={`Flip ${card.name}`}
                  >
                    <FlipHorizontal2 className="h-3 w-3" />
                  </button>
                )}
              </div>
            </div>
          );
        })}

        {/* Crisp Horizontal Insertion Drop Indicator */}
        {indicatorTop !== null && (
          <div
            aria-hidden="true"
            style={{ top: `${indicatorTop}px`, zIndex: cards.length + 20 }}
            className="pointer-events-none absolute inset-x-0 flex items-center"
          >
            <span className="h-2.5 w-2.5 -ml-1 rounded-full bg-[#2F71E3] shadow-[0_0_8px_rgba(47,113,227,0.95)]" />
            <span className="h-1 flex-1 rounded-full bg-[#2F71E3] shadow-[0_0_10px_rgba(47,113,227,0.9)]" />
            <span className="h-2.5 w-2.5 -mr-1 rounded-full bg-[#2F71E3] shadow-[0_0_8px_rgba(47,113,227,0.95)]" />
          </div>
        )}
      </div>
    );
  };

  // Compute safe fixed coordinates for the floating tucked-card preview
  const previewStyle = (() => {
    if (!hoveredPreview || draggedCardId) return null;
    const previewW = 232;
    const previewH = 368;
    const margin = 12;
    const vw = typeof window !== "undefined" ? window.innerWidth : 1440;
    const vh = typeof window !== "undefined" ? window.innerHeight : 900;

    let left = hoveredPreview.rect.right + margin;
    if (left + previewW > vw - margin) {
      left = Math.max(margin, hoveredPreview.rect.left - previewW - margin);
    }
    const top = Math.max(
      margin,
      Math.min(hoveredPreview.rect.top - 8, vh - previewH - margin)
    );
    return { left, top, width: previewW };
  })();

  const isSideboardHighlighted = dropTarget?.kind === "sideboard";

  const renderBetweenColumnZone = (insertIndex: number, isEdge: "start" | "mid" | "end") => {
    const isActive =
      dropTarget?.kind === "between-columns" &&
      dropTarget.insertIndex === insertIndex;
    const isDragging = draggedCardId !== null;

    if (isEdge === "end") {
      return (
        <div
          key={`gap-${insertIndex}`}
          data-testid="between-column-dropzone"
          data-insert-index={insertIndex}
          onDragOver={(e) => handleBetweenColumnsDragOver(e, insertIndex)}
          onDrop={(e) => handleBetweenColumnsDrop(e, insertIndex)}
          style={{ minHeight: `${Math.ceil(cardHeight)}px` }}
          title="Drag a card here to create a new column"
          className={[
            "ml-3 flex shrink-0 flex-col items-center justify-center gap-1.5 rounded-xl border-2 border-dashed px-2 py-4 text-center transition-all",
            isActive
              ? "w-24 border-[#2F71E3] bg-[#2F71E3]/15 text-[#245EC4] dark:text-[#6EA0F7] shadow-sm"
              : isDragging
                ? "w-16 border-[#2F71E3]/60 bg-[#2F71E3]/6 text-[#245EC4] dark:text-[#6EA0F7]"
                : "w-12 border-[var(--border-strong)]/60 bg-[var(--surface-muted)]/25 text-[var(--text-muted)] hover:border-[#2F71E3]/60 hover:text-[var(--text)]",
          ].join(" ")}
        >
          <Plus className="h-4 w-4 shrink-0" />
          <span className="text-[10px] font-bold leading-tight">Column</span>
        </div>
      );
    }

    const widthClass =
      isEdge === "start"
        ? isActive
          ? "w-8 mr-1.5"
          : isDragging
            ? "w-4 mr-1"
            : "w-0"
        : isActive
          ? "w-8"
          : isDragging
            ? "w-5"
            : "w-3";

    return (
      <div
        key={`gap-${insertIndex}`}
        data-testid="between-column-dropzone"
        data-insert-index={insertIndex}
        onDragOver={(e) => handleBetweenColumnsDragOver(e, insertIndex)}
        onDrop={(e) => handleBetweenColumnsDrop(e, insertIndex)}
        style={{ minHeight: `${Math.ceil(cardHeight)}px` }}
        className={[
          "relative flex shrink-0 self-stretch items-stretch justify-center transition-[width] duration-150",
          widthClass,
        ].join(" ")}
      >
        {isActive && (
          <div
            aria-hidden="true"
            className="pointer-events-none flex flex-col items-center py-1"
          >
            <span className="h-2.5 w-2.5 rounded-full bg-[#2F71E3] shadow-[0_0_8px_rgba(47,113,227,0.95)]" />
            <span className="w-1 flex-1 rounded-full bg-[#2F71E3] shadow-[0_0_10px_rgba(47,113,227,0.9)]" />
            <span className="h-2.5 w-2.5 rounded-full bg-[#2F71E3] shadow-[0_0_8px_rgba(47,113,227,0.95)]" />
          </div>
        )}
        {!isActive && isDragging && isEdge === "mid" && (
          <div
            aria-hidden="true"
            className="pointer-events-none my-4 w-px rounded-full bg-[#2F71E3]/30"
          />
        )}
      </div>
    );
  };

  return (
    <section
      data-testid="draft-deck-builder"
      aria-label="Draft Deck Builder"
      className="border-t border-[var(--border)] bg-[var(--surface)]"
    >
      {/* Hidden 0-height grid track probe — matches DraftSimView pack grid pixel-for-pixel */}
      <div className="px-4 sm:px-5">
        <div
          aria-hidden="true"
          className="pointer-events-none grid h-0 overflow-hidden grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-7"
        >
          <div ref={trackProbeRef} className="h-px w-full" />
        </div>
      </div>

      {/* Collapsed Bar (NO summary information shown when collapsed) OR Expanded Summary Strip */}
      {!isOpen ? (
        <button
          type="button"
          data-testid="deck-builder-toggle"
          onClick={() => setIsOpen(true)}
          aria-expanded={false}
          aria-label="Expand Deck Builder"
          className="flex w-full items-center justify-between bg-[var(--surface-muted)]/35 px-4 py-2.5 text-left transition hover:bg-[var(--surface-muted)]/60 sm:px-5 cursor-pointer"
        >
          <span className="flex items-center gap-2 whitespace-nowrap">
            <Layers className="h-4 w-4 shrink-0 text-[#2F71E3] dark:text-[#6EA0F7]" />
            <span className="text-sm font-extrabold tracking-tight text-[var(--text)]">
              Deck Builder
            </span>
          </span>
          <span className="inline-flex h-7 w-7 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)]">
            <ChevronDown className="h-4 w-4" />
          </span>
        </button>
      ) : (
        <>
          <div className="border-b border-[var(--border)] bg-[var(--surface-muted)]/35 px-4 py-2.5 sm:px-5">
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              {/* Left: Title, Stacked Main Deck / Sideboard Counts, Stats, and 0..6+ Mana Curve */}
              <div className="flex flex-wrap items-center gap-x-3 gap-y-2">
                <div className="flex items-center gap-2 whitespace-nowrap">
                  <Layers className="h-4 w-4 shrink-0 text-[#2F71E3] dark:text-[#6EA0F7]" />
                  <h3 className="text-sm font-extrabold tracking-tight text-[var(--text)]">
                    Deck Builder
                  </h3>
                </div>

                {/* Live Deck Counters */}
                <div
                  data-testid="deck-stats-bar"
                  className="flex flex-wrap items-center gap-1.5"
                >
                  {/* Stacked Main Deck (#) & Sideboard (#) labels */}
                  <div
                    data-testid="deck-qty-stack"
                    className="flex flex-col justify-center gap-0.5 rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2.5 py-1 text-[11px] font-bold leading-tight"
                  >
                    <span
                      data-testid="stat-main-count"
                      className={[
                        "whitespace-nowrap tabular-nums",
                        stats.mainCount >= 40
                          ? "text-emerald-600 dark:text-emerald-400"
                          : "text-[#245EC4] dark:text-[#6EA0F7]",
                      ].join(" ")}
                    >
                      Main Deck ({stats.mainCount})
                    </span>
                    <span
                      data-testid="stat-sideboard-count"
                      className="whitespace-nowrap tabular-nums text-[var(--text-muted)]"
                    >
                      Sideboard ({stats.sideboardCount})
                    </span>
                  </div>

                  <span
                    data-testid="stat-creatures"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    <span>Creatures</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--text)]">
                      {stats.creatureCount}
                    </span>
                  </span>

                  <span
                    data-testid="stat-non-creatures"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    <span>Non-Creatures</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--text)]">
                      {stats.nonCreatureSpellCount}
                    </span>
                  </span>

                  <span
                    data-testid="stat-lands"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    <span>Lands</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--text)]">
                      {stats.landCount}
                    </span>
                  </span>

                  <span
                    data-testid="stat-avg-mv"
                    className="inline-flex items-center gap-1 whitespace-nowrap rounded-lg border border-[var(--border)] bg-[var(--surface)] px-2 py-1 text-[11px] font-medium text-[var(--text-muted)]"
                  >
                    <span>Avg MV</span>
                    <span className="font-mono font-bold tabular-nums text-[var(--text)]">
                      {formattedAvgMv}
                    </span>
                  </span>
                </div>

                {/* Compact Mana Curve Histogram (0, 1, 2, 3, 4, 5, 6+) */}
                <div
                  data-testid="mana-curve-chart"
                  aria-label="Mana Curve"
                  className="flex items-end gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface)] px-2 py-1"
                >
                  {CURVE_BUCKETS.map((bucket) => {
                    const count = stats.curve[bucket] ?? 0;
                    const heightPx =
                      count > 0
                        ? Math.max(4, Math.round((count / maxCurveCount) * 18))
                        : 2;
                    return (
                      <div
                        key={bucket}
                        data-testid={`curve-bucket-${bucket}`}
                        title={`MV ${bucket}: ${count} ${
                          count === 1 ? "spell" : "spells"
                        }`}
                        className="flex w-4 shrink-0 flex-col items-center gap-0.5"
                      >
                        <span
                          className={[
                            "font-mono text-[9px] font-bold leading-none tabular-nums whitespace-nowrap",
                            count > 0
                              ? "text-[var(--text)]"
                              : "text-transparent select-none",
                          ].join(" ")}
                        >
                          {count}
                        </span>
                        <div className="flex h-[18px] w-full items-end justify-center">
                          <div
                            style={{ height: `${heightPx}px` }}
                            className={[
                              "w-2.5 rounded-t-[3px] transition-[height] duration-200",
                              count > 0
                                ? "bg-gradient-to-t from-[#2F71E3] to-[#6EA0F7]"
                                : "bg-[var(--border-strong)]/60",
                            ].join(" ")}
                          />
                        </div>
                        <span className="whitespace-nowrap font-mono text-[9px] leading-none text-[var(--text-muted)]">
                          {bucket}
                        </span>
                      </div>
                    );
                  })}
                </div>
              </div>

              {/* Right: Collapse Chevron */}
              <button
                type="button"
                data-testid="deck-builder-toggle"
                onClick={() => setIsOpen(false)}
                aria-expanded={true}
                aria-label="Collapse Deck Builder"
                title="Collapse Deck Builder"
                className="inline-flex h-8 w-8 shrink-0 items-center justify-center rounded-lg border border-[var(--border)] bg-[var(--surface)] text-[var(--text-muted)] transition hover:border-[#2F71E3]/70 hover:text-[var(--text)] cursor-pointer"
              >
                <ChevronUp className="h-4 w-4" />
              </button>
            </div>

            <p className="mt-1.5 text-[11px] text-[var(--text-muted)]">
              Drag to rearrange columns or drop between columns · Click card to
              move Deck ↔ Sideboard
            </p>
          </div>

          {/* Main Deck Scroll Area + Collapsible Vertical Sideboard Rail on Right */}
          <div
            className="flex items-stretch overflow-hidden"
            onDragLeave={(e) => {
              if (!e.currentTarget.contains(e.relatedTarget as Node | null)) {
                setDropTarget(null);
              }
            }}
          >
            {/* Main Deck Columns Zone — expands to full width when Sideboard is closed, scrolls horizontally when Sideboard opens and overflows */}
            <div
              data-testid="main-deck-scroll-area"
              className="thin-scroll min-w-0 flex-1 overflow-x-auto px-4 py-4 sm:px-5"
            >
              <div className="flex w-max min-w-full items-start">
                {deckState.columns.length === 0 ? (
                  <div
                    data-testid="empty-main-deck-dropzone"
                    style={{ width: `${cardWidth}px` }}
                    onDragOver={(e) => handleBetweenColumnsDragOver(e, 0)}
                    onDrop={(e) => handleBetweenColumnsDrop(e, 0)}
                    className="flex shrink-0 flex-col"
                  >
                    {renderCardStack(
                      [],
                      "main",
                      dropTarget?.kind === "between-columns" &&
                        dropTarget.insertIndex === 0
                        ? 0
                        : null,
                      hasCards
                        ? "Drop or click a Sideboard card to add to Main Deck"
                        : "Draft cards to build your deck"
                    )}
                  </div>
                ) : (
                  <>
                    {renderBetweenColumnZone(0, "start")}
                    {deckState.columns.map((col, colIdx) => {
                      const avgMv = getColumnAverageMv(col);
                      const isColDrop =
                        dropTarget?.kind === "column" &&
                        dropTarget.columnId === col.id;

                      return (
                        <React.Fragment key={col.id}>
                          <div
                            data-testid="deck-column"
                            data-column-id={col.id}
                            data-avg-mv={
                              avgMv !== null ? avgMv.toFixed(2) : ""
                            }
                            style={{ width: `${cardWidth}px` }}
                            onDragOver={(e) => handleColumnDragOver(e, col)}
                            onDrop={(e) => handleColumnDrop(e, col)}
                            className={[
                              "flex shrink-0 flex-col rounded-xl transition-colors",
                              isColDrop
                                ? "bg-[#2F71E3]/8 ring-2 ring-[#2F71E3]/55"
                                : "",
                            ].join(" ")}
                          >
                            {renderCardStack(
                              col.cards,
                              "main",
                              isColDrop ? dropTarget.insertIndex : null,
                              "Drop card here"
                            )}
                          </div>

                          {colIdx < deckState.columns.length - 1 &&
                            renderBetweenColumnZone(colIdx + 1, "mid")}
                        </React.Fragment>
                      );
                    })}
                    {renderBetweenColumnZone(deckState.columns.length, "end")}
                  </>
                )}
              </div>
            </div>

            {/* Vertical "Sideboard" Toggle Bar on the Right */}
            <button
              type="button"
              data-testid="sideboard-toggle-bar"
              onClick={() => setIsSideboardOpen((o) => !o)}
              onDragOver={handleSideboardBarDragOver}
              onDrop={handleSideboardBarDrop}
              aria-expanded={isSideboardOpen}
              aria-label={isSideboardOpen ? "Close Sideboard" : "Open Sideboard"}
              title={isSideboardOpen ? "Close Sideboard" : "Open Sideboard"}
              style={{ minHeight: `${Math.ceil(cardHeight) + 32}px` }}
              className={[
                "flex w-9 shrink-0 flex-col items-center justify-center gap-2 border-l border-[var(--border)] bg-[var(--surface-muted)]/60 py-4 transition-colors cursor-pointer select-none",
                isSideboardHighlighted && !isSideboardOpen
                  ? "border-l-[#2F71E3] bg-[#2F71E3]/15 text-[#245EC4] dark:text-[#6EA0F7]"
                  : "text-[var(--text-muted)] hover:bg-[var(--surface-muted)] hover:text-[var(--text)]",
              ].join(" ")}
            >
              {isSideboardOpen ? (
                <ChevronRight className="h-3.5 w-3.5 shrink-0" />
              ) : (
                <ChevronLeft className="h-3.5 w-3.5 shrink-0" />
              )}
              <span
                style={{ writingMode: "vertical-rl" }}
                className="rotate-180 whitespace-nowrap text-[11px] font-bold tracking-wider uppercase"
              >
                Sideboard
              </span>
            </button>

            {/* Collapsible Sideboard Panel (Right of the Vertical Bar) */}
            {isSideboardOpen && (
              <div
                data-testid="sideboard-panel"
                className="shrink-0 border-l border-[var(--border)] bg-[var(--surface-muted)]/20 px-3 py-4"
              >
                <div
                  data-testid="sideboard-column"
                  style={{ width: `${cardWidth}px` }}
                  onDragOver={handleSideboardDragOver}
                  onDrop={handleSideboardDrop}
                  className={[
                    "flex flex-col rounded-xl transition-colors",
                    isSideboardHighlighted
                      ? "bg-[#2F71E3]/8 ring-2 ring-[#2F71E3]/55"
                      : "",
                  ].join(" ")}
                >
                  {renderCardStack(
                    deckState.sideboard,
                    "sideboard",
                    isSideboardHighlighted ? dropTarget.insertIndex : null,
                    "Drop or click cards to sideboard"
                  )}
                </div>
              </div>
            )}
          </div>
        </>
      )}

      {/* Non-shifting Floating Preview when hovering a tucked card */}
      {isOpen && hoveredPreview && previewStyle && (
        <div
          aria-hidden="true"
          style={{
            left: `${previewStyle.left}px`,
            top: `${previewStyle.top}px`,
            width: `${previewStyle.width}px`,
          }}
          className="pointer-events-none fixed z-50 overflow-hidden rounded-2xl border border-[var(--border-strong)] bg-[var(--surface)] p-1.5 shadow-2xl shadow-black/45"
        >
          <div
            className={[
              "relative overflow-hidden rounded-[4.8%/3.4%] bg-stone-900",
              hoveredPreview.card.foil ? "foil-shimmer" : "",
            ].join(" ")}
          >
            <img
              src={
                flippedIds[hoveredPreview.card.instanceId] &&
                hoveredPreview.card.backImageUrl
                  ? hoveredPreview.card.backImageUrl
                  : hoveredPreview.card.imageUrl
              }
              alt={hoveredPreview.card.name}
              className="aspect-[488/680] w-full object-cover"
              draggable={false}
            />
            {(hoveredPreview.card.foil || hoveredPreview.card.treatment) && (
              <div className="absolute top-1.5 left-1.5 flex flex-wrap gap-1">
                {hoveredPreview.card.foil && (
                  <span className="rounded bg-gradient-to-r from-[#2F71E3] via-cyan-300 to-fuchsia-400 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-stone-950 shadow">
                    Foil
                  </span>
                )}
                {hoveredPreview.card.treatment && (
                  <span className="rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-semibold text-white backdrop-blur-xs shadow">
                    {hoveredPreview.card.treatment}
                  </span>
                )}
              </div>
            )}
          </div>
          <div className="mt-1.5 flex items-center justify-between gap-2 px-1 pb-0.5">
            <span className="truncate text-[11px] font-bold text-[var(--text)]">
              {hoveredPreview.card.name}
            </span>
            <span className="shrink-0 rounded bg-[var(--surface-muted)] px-1.5 py-0.5 font-mono text-[10px] font-bold text-[var(--text-muted)]">
              MV {getCardManaValue(hoveredPreview.card)} ·{" "}
              {getCardTypeLabel(hoveredPreview.card)}
            </span>
          </div>
          <div className="px-1 text-[10px] text-[var(--text-muted)]">
            {hoveredPreview.zone === "main"
              ? "Click → Sideboard · Drag to rearrange"
              : "Click → Main Deck · Drag to place"}
          </div>
        </div>
      )}
    </section>
  );
}
