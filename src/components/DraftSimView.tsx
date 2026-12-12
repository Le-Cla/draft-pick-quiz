"use client";

import React, { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  ArrowLeft,
  ArrowRight,
  CheckCircle2,
  Crown,
  FlipHorizontal2,
  RotateCcw,
  Sparkles,
  XCircle,
} from "lucide-react";
import {
  addDraftedCardToDeck,
  createEmptyDeckState,
  type DraftDeckState,
} from "@/lib/deckBuilder";
import { DraftDeckBuilder } from "./DraftDeckBuilder";
import {
  advanceDraftPod,
  createDraftPod,
  evaluateDraftPick,
  formatMetric,
  getMetricValue,
  getRatingsMap,
  type DraftPickEvaluation,
  type DraftPodState,
} from "@/lib/quizLogic";
import type {
  DraftFormat,
  HistoryEntry,
  ManaColor,
  PackCard,
  QuizMetric,
  SetDataset,
} from "@/lib/types";

interface DraftSimViewProps {
  dataset: SetDataset;
  format: DraftFormat;
  metric: QuizMetric;
  onRecordResult: (entry: HistoryEntry) => void;
  onStartFreshDraft?: () => void;
}

const REVEAL_ANIM_MS = 860;

const MANA_OPTIONS: Array<{
  code: ManaColor;
  name: string;
  svgUri: string;
}> = [
  { code: "W", name: "White", svgUri: "https://svgs.scryfall.io/card-symbols/W.svg" },
  { code: "U", name: "Blue", svgUri: "https://svgs.scryfall.io/card-symbols/U.svg" },
  { code: "B", name: "Black", svgUri: "https://svgs.scryfall.io/card-symbols/B.svg" },
  { code: "R", name: "Red", svgUri: "https://svgs.scryfall.io/card-symbols/R.svg" },
  { code: "G", name: "Green", svgUri: "https://svgs.scryfall.io/card-symbols/G.svg" },
];

export function DraftSimView({
  dataset,
  format,
  metric,
  onRecordResult,
  onStartFreshDraft,
}: DraftSimViewProps) {
  const ratings = useMemo(
    () => getRatingsMap(dataset, format),
    [dataset, format]
  );

  const [pod, setPod] = useState<DraftPodState>(() =>
    createDraftPod(dataset, 1, [])
  );
  const [selectedColors, setSelectedColors] = useState<ManaColor[]>([]);
  const [evaluation, setEvaluation] = useState<DraftPickEvaluation | null>(
    null
  );
  const [animProgress, setAnimProgress] = useState(0);
  const [animFinished, setAnimFinished] = useState(false);
  const [flippedIds, setFlippedIds] = useState<Record<string, boolean>>({});
  const [deckState, setDeckState] = useState<DraftDeckState>(() =>
    createEmptyDeckState()
  );

  const [packStats, setPackStats] = useState<{
    ratedPicks: number;
    correctPicks: number;
    totalDelta: number;
  }>({ ratedPicks: 0, correctPicks: 0, totalDelta: 0 });

  const rafRef = useRef<number | null>(null);

  const stopAnim = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
  }, []);

  // Reset entire draft pod & color identity whenever dataset, format, or metric changes
  useEffect(() => {
    stopAnim();
    setPod(createDraftPod(dataset, 1, []));
    setSelectedColors([]);
    setEvaluation(null);
    setAnimProgress(0);
    setAnimFinished(false);
    setFlippedIds({});
    setDeckState(createEmptyDeckState());
    setPackStats({ ratedPicks: 0, correctPicks: 0, totalDelta: 0 });
    return stopAnim;
  }, [dataset, format, metric, stopAnim]);

  const toggleColor = useCallback((color: ManaColor) => {
    setSelectedColors((prev) =>
      prev.includes(color) ? prev.filter((c) => c !== color) : [...prev, color]
    );
  }, []);

  const currentPack = pod.packs[0];
  const cardsInPack = currentPack?.cards ?? [];

  const ratedCardsInPack = useMemo(
    () =>
      cardsInPack.filter(
        (c) => getMetricValue(ratings[c.cardKey], metric) !== null
      ),
    [cardsInPack, ratings, metric]
  );

  const isWheeledPack = pod.pickNumber >= 9;

  const startRevealAnimation = useCallback(() => {
    stopAnim();
    setAnimProgress(0);
    setAnimFinished(false);
    const startTime = performance.now();

    const step = (now: number) => {
      const t = Math.min(1, (now - startTime) / REVEAL_ANIM_MS);
      const eased = 1 - Math.pow(1 - t, 3);
      setAnimProgress(eased);
      if (t < 1) {
        rafRef.current = requestAnimationFrame(step);
      } else {
        rafRef.current = null;
        setAnimProgress(1);
        setAnimFinished(true);
      }
    };

    rafRef.current = requestAnimationFrame(step);
  }, [stopAnim]);

  const handleCardClick = useCallback(
    (card: PackCard, allowLowData = false) => {
      if (evaluation || pod.packComplete) return;

      const val = getMetricValue(ratings[card.cardKey], metric);
      if (val === null && !allowLowData && ratedCardsInPack.length > 0) return;

      const evalResult = evaluateDraftPick(
        cardsInPack,
        card.instanceId,
        ratings,
        metric,
        selectedColors
      );
      setEvaluation(evalResult);
      startRevealAnimation();

      if (!evalResult.unratedPack && !evalResult.pickedUnrated) {
        setPackStats((prev) => ({
          ratedPicks: prev.ratedPicks + 1,
          correctPicks: prev.correctPicks + (evalResult.correct ? 1 : 0),
          totalDelta: prev.totalDelta + (evalResult.delta ?? 0),
        }));

        onRecordResult({
          id: `ds-${pod.packNumber}-${pod.pickNumber}-${Date.now()}`,
          roundLabel: `P${pod.packNumber}P${pod.pickNumber}`,
          correct: evalResult.correct,
          withinMargin: evalResult.withinMargin,
          pickedName: evalResult.pickedCard.name,
          pickedValue: evalResult.pickedValue,
          bestName: evalResult.bestCard?.name || evalResult.pickedCard.name,
          bestValue: evalResult.bestValue,
          delta: evalResult.delta,
        });
      }
    },
    [
      evaluation,
      pod.packComplete,
      pod.packNumber,
      pod.pickNumber,
      ratings,
      metric,
      ratedCardsInPack.length,
      cardsInPack,
      selectedColors,
      startRevealAnimation,
      onRecordResult,
    ]
  );

  const handleNextPick = useCallback(() => {
    if (pod.packComplete) return;

    const pickedId =
      evaluation?.pickedCard.instanceId || cardsInPack[0]?.instanceId;
    if (!pickedId) return;

    const draftedCard =
      cardsInPack.find((c) => c.instanceId === pickedId) ??
      evaluation?.pickedCard ??
      cardsInPack[0];

    stopAnim();
    setPod((prev) => advanceDraftPod(prev, pickedId, ratings));
    if (draftedCard) {
      setDeckState((prev) => addDraftedCardToDeck(prev, draftedCard, 6));
    }
    setEvaluation(null);
    setAnimProgress(0);
    setAnimFinished(false);
    setFlippedIds({});
  }, [pod.packComplete, evaluation, cardsInPack, ratings, stopAnim]);

  const handleStartNextPack = useCallback(
    (nextPackNumber: number) => {
      stopAnim();
      setPod((prev) =>
        createDraftPod(
          dataset,
          nextPackNumber,
          nextPackNumber === 1 ? [] : prev.draftedPool
        )
      );
      if (nextPackNumber === 1) {
        setSelectedColors([]);
        setDeckState(createEmptyDeckState());
      }
      setEvaluation(null);
      setAnimProgress(0);
      setAnimFinished(false);
      setFlippedIds({});
      setPackStats({ ratedPicks: 0, correctPicks: 0, totalDelta: 0 });
      if (nextPackNumber === 1 && onStartFreshDraft) {
        onStartFreshDraft();
      }
    },
    [dataset, onStartFreshDraft, stopAnim]
  );

  // Manual Enter/Space to advance ONLY after user has picked (and not interacting with Deck Builder)
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement ||
        (e.target instanceof HTMLElement &&
          e.target.closest('[data-testid="draft-deck-builder"]'))
      ) {
        return;
      }
      if (
        (evaluation || (ratedCardsInPack.length === 0 && !pod.packComplete)) &&
        (e.key === "Enter" || e.key === " ")
      ) {
        e.preventDefault();
        handleNextPick();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [evaluation, ratedCardsInPack.length, pod.packComplete, handleNextPick]);

  const marginCallout =
    metric === "gihWr" ? "Within 1% Margin" : "Within .5 Margin";

  const allUnratedRemaining =
    !pod.packComplete && cardsInPack.length > 0 && ratedCardsInPack.length === 0;

  const canAdvance =
    !pod.packComplete && (Boolean(evaluation) || allUnratedRemaining);
  const nextPickLabel =
    cardsInPack.length <= 1 ? "Finish Pack" : `Next Pick (${pod.pickNumber + 1})`;

  return (
    <div className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      {/* Top Draft Header — Left: Pack/Pick | Center: Current Color Identity | Right: Next Pick & New Pack */}
      <div className="grid grid-cols-1 items-center gap-3 border-b border-[var(--border)] px-5 py-3.5 md:grid-cols-[1fr_auto_1fr]">
        {/* Left: Pack/Pick & Prompt */}
        <div className="justify-self-start">
          <div className="flex flex-wrap items-center gap-2">
            <span className="font-mono text-sm font-extrabold tracking-tight text-[#2F71E3] dark:text-[#6EA0F7]">
              Pack {pod.packNumber} ·{" "}
              {pod.packComplete ? "Complete" : `Pick ${pod.pickNumber}`}
            </span>

            <span className="inline-flex items-center gap-1 rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 text-[11px] font-medium text-[var(--text-muted)]">
              {pod.passDirection === "left" ? (
                <>
                  <ArrowLeft className="h-3 w-3" /> Pass Left
                </>
              ) : (
                <>
                  Pass Right <ArrowRight className="h-3 w-3" />
                </>
              )}
            </span>

            {!pod.packComplete && (
              <span className="rounded-full bg-[var(--surface-muted)] px-2.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
                {cardsInPack.length}{" "}
                {cardsInPack.length === 1 ? "card" : "cards"}
              </span>
            )}

            {!pod.packComplete && isWheeledPack && (
              <span className="inline-flex items-center gap-1 rounded-full bg-[#2F71E3]/15 px-2.5 py-0.5 text-[11px] font-semibold text-[#245EC4] dark:text-[#6EA0F7]">
                <Sparkles className="h-3 w-3" />
                Wheeled
              </span>
            )}
          </div>

          {!pod.packComplete && (
            <p className="mt-1 text-xs text-[var(--text-muted)]">
              {evaluation
                ? evaluation.pickedUnrated
                  ? "Not Enough Data — pick not scored. Review the pack, then click Next Pick to continue."
                  : evaluation.noCardsInColors
                    ? "No rated cards in your colors this pick — graded overall. Click Next Pick to continue."
                    : "Review the pack, then click Next Pick to continue."
                : allUnratedRemaining
                  ? "Hover a card to Pick Anyway, or click Next Pick to continue."
                  : metric === "gihWr"
                    ? selectedColors.length > 0
                      ? `Select the highest Winrate in Hand card in ${selectedColors.join("")} (or colorless).`
                      : "Select the card with the highest Winrate in Hand."
                    : selectedColors.length > 0
                      ? `Select the lowest ALSA card in ${selectedColors.join("")} (or colorless).`
                      : "Select the card with the lowest ALSA."}
            </p>
          )}
        </div>

        {/* Center: Current Color Identity Box (Centered horizontally with label centered above mana symbols) */}
        <div className="justify-self-center">
          {!pod.packComplete && (
            <div
              data-testid="color-identity-box"
              className="group/tip relative flex flex-col items-center gap-1 rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] px-2.5 py-1.5"
            >
              <span className="text-center text-[11px] font-bold leading-none tracking-tight text-[var(--text-muted)]">
                Current Color Identity
              </span>

              <div className="flex items-center justify-center gap-1.5 pt-0.5">
                {MANA_OPTIONS.map((mana) => {
                  const active = selectedColors.includes(mana.code);
                  return (
                    <button
                      key={mana.code}
                      type="button"
                      onClick={() => toggleColor(mana.code)}
                      aria-pressed={active}
                      aria-label={`Toggle ${mana.name}`}
                      title={mana.name}
                      className={[
                        "flex h-6 w-6 items-center justify-center rounded-full transition-[opacity,filter] duration-150 cursor-pointer",
                        active
                          ? "opacity-100 grayscale-0"
                          : "opacity-30 grayscale hover:opacity-70 hover:grayscale-0",
                      ].join(" ")}
                    >
                      <img
                        src={mana.svgUri}
                        alt={mana.name}
                        className="h-6 w-6 rounded-full object-contain"
                        draggable={false}
                      />
                    </button>
                  );
                })}
              </div>

              <div
                role="tooltip"
                className="pointer-events-none absolute top-full left-1/2 z-40 mt-2 w-64 -translate-x-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-center text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
              >
                Toggle your current draft colors (deselect all for any color).
                Best For You and margin use your selected colors while still
                highlighting #1 Overall.
              </div>
            </div>
          )}
        </div>

        {/* Right: Top-Right Next Pick & New Pack */}
        <div className="flex items-center gap-2 justify-self-start md:justify-self-end">
          <button
            type="button"
            onClick={handleNextPick}
            disabled={!canAdvance}
            aria-hidden={!canAdvance}
            tabIndex={canAdvance ? 0 : -1}
            className={[
              "inline-flex items-center gap-1.5 rounded-lg bg-[#2F71E3] px-3.5 py-1.5 text-xs font-bold text-white shadow-xs transition hover:bg-[#245EC4]",
              canAdvance
                ? "opacity-100 cursor-pointer"
                : "invisible pointer-events-none opacity-0",
            ].join(" ")}
          >
            <span>{nextPickLabel}</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>

          <button
            type="button"
            onClick={() => handleStartNextPack(1)}
            className="inline-flex items-center gap-1.5 rounded-lg border border-[var(--border)] bg-[var(--surface-muted)] px-3 py-1.5 text-xs font-semibold text-[var(--text)] transition hover:border-[#2F71E3]/70 cursor-pointer"
          >
            <RotateCcw className="h-3.5 w-3.5" />
            <span>New Pack</span>
          </button>
        </div>
      </div>

      {/* Main Full-Width Pack Grid OR Pack Summary */}
      <div className="p-4 sm:p-5">
        {pod.packComplete ? (
          <div className="mx-auto flex max-w-xl flex-col items-center py-8 text-center">
            <div className="mb-3 flex h-12 w-12 items-center justify-center rounded-2xl bg-[#2F71E3]/15 text-[#2F71E3] dark:text-[#6EA0F7]">
              <Crown className="h-6 w-6" />
            </div>
            <h3 className="text-xl font-extrabold tracking-tight">
              Pack {pod.packNumber} Complete!
            </h3>
            <p className="mt-1 text-sm text-[var(--text-muted)]">
              Drafted {pod.draftedPool.length}{" "}
              {pod.draftedPool.length === 1 ? "card" : "cards"}.
            </p>

            <div className="mt-5 grid w-full grid-cols-2 gap-3">
              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-4">
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Pack {pod.packNumber} Accuracy
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold">
                  {packStats.ratedPicks > 0
                    ? `${Math.round(
                        (packStats.correctPicks / packStats.ratedPicks) * 100
                      )}%`
                    : "—"}
                </div>
                <div className="font-mono text-xs text-[var(--text-muted)]">
                  {packStats.correctPicks} / {packStats.ratedPicks}
                </div>
              </div>

              <div className="rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-4">
                <div className="text-xs font-medium text-[var(--text-muted)]">
                  Avg Gap from #1
                </div>
                <div className="mt-1 font-mono text-2xl font-extrabold">
                  {packStats.ratedPicks > 0
                    ? metric === "gihWr"
                      ? `${(
                          (packStats.totalDelta / packStats.ratedPicks) *
                          100
                        ).toFixed(2)}%`
                      : (packStats.totalDelta / packStats.ratedPicks).toFixed(2)
                    : "—"}
                </div>
                <div className="text-xs text-[var(--text-muted)]">
                  {metric === "gihWr" ? "Winrate" : "ALSA"}
                </div>
              </div>
            </div>

            <div className="mt-6 flex flex-wrap items-center justify-center gap-3">
              {pod.packNumber < 3 && (
                <button
                  type="button"
                  onClick={() => handleStartNextPack(pod.packNumber + 1)}
                  className="inline-flex items-center gap-2 rounded-xl bg-[#2F71E3] px-5 py-2.5 text-sm font-bold text-white shadow-sm transition hover:bg-[#245EC4] cursor-pointer"
                >
                  <span>
                    Draft Pack {pod.packNumber + 1} (Pass{" "}
                    {(pod.packNumber + 1) % 2 === 0 ? "Right →" : "Left ←"})
                  </span>
                </button>
              )}
              <button
                type="button"
                onClick={() => handleStartNextPack(1)}
                className="inline-flex items-center gap-2 rounded-xl border border-[var(--border-strong)] bg-[var(--surface-muted)] px-4 py-2.5 text-sm font-semibold text-[var(--text)] transition hover:border-[#2F71E3] cursor-pointer"
              >
                <RotateCcw className="h-4 w-4" />
                <span>New Draft (Pack 1)</span>
              </button>
            </div>
          </div>
        ) : (
          <div className="grid grid-cols-2 gap-3 sm:grid-cols-3 md:grid-cols-5 lg:grid-cols-5 xl:grid-cols-7">
            {cardsInPack.map((card) => {
              const rating = ratings[card.cardKey];
              const metricVal = getMetricValue(rating, metric);
              const isLowData = metricVal === null;
              const isFlipped = Boolean(flippedIds[card.instanceId]);
              const imgSrc =
                isFlipped && card.backImageUrl
                  ? card.backImageUrl
                  : card.imageUrl;

              const isPicked =
                evaluation?.pickedCard.instanceId === card.instanceId;
              const isPickedUnrated = Boolean(
                evaluation && isPicked && evaluation.pickedUnrated
              );
              const isBestForYou =
                evaluation?.bestInstanceIds.has(card.instanceId) ?? false;
              const isOverallBest =
                evaluation?.overallBestInstanceIds.has(card.instanceId) ?? false;
              const isInMargin =
                evaluation?.marginInstanceIds.has(card.instanceId) ?? false;
              const isMissedPick = Boolean(
                evaluation &&
                  isPicked &&
                  !evaluation.correct &&
                  !evaluation.pickedUnrated
              );
              const isOverallOnly = Boolean(
                evaluation?.colorFiltered && isOverallBest && !isBestForYou
              );

              let ringClass = "border-[var(--border)]";
              if (evaluation) {
                if (isPickedUnrated) {
                  ringClass =
                    "border-[#2F71E3] ring-2 ring-[#2F71E3]/50 shadow-lg shadow-[#2F71E3]/15";
                } else if (isBestForYou) {
                  ringClass =
                    "border-emerald-500 ring-2 ring-emerald-500/50 shadow-lg shadow-emerald-500/15";
                } else if (isPicked && evaluation.correct) {
                  ringClass =
                    "border-teal-500 ring-2 ring-teal-500/50 shadow-lg shadow-teal-500/15";
                } else if (isMissedPick) {
                  ringClass =
                    "border-rose-500 ring-2 ring-rose-500/50 shadow-lg shadow-rose-500/15";
                } else if (isOverallOnly) {
                  ringClass =
                    "border-amber-400/90 ring-2 ring-amber-400/40 shadow-lg shadow-amber-400/10";
                } else if (isInMargin) {
                  ringClass = "border-teal-500/55 ring-1 ring-teal-500/30";
                }
              } else if (!isLowData) {
                ringClass =
                  "border-[var(--border)] hover:border-[#2F71E3] hover:shadow-lg";
              } else {
                ringClass =
                  "border-[var(--border)] hover:border-[#2F71E3]/60";
              }

              const clickable = !evaluation && !isLowData;
              const showPickAnyway = !evaluation && isLowData;

              const animatedPrimaryVal =
                metricVal !== null ? metricVal * animProgress : null;
              const secondaryVal =
                metric === "gihWr"
                  ? rating?.alsa ?? null
                  : rating?.gihWr ?? null;

              return (
                <div
                  key={card.instanceId}
                  data-testid="pack-card"
                  data-low-data={isLowData ? "true" : "false"}
                  role={clickable ? "button" : undefined}
                  tabIndex={clickable ? 0 : -1}
                  onClick={() => clickable && handleCardClick(card)}
                  onKeyDown={(e) => {
                    if (clickable && (e.key === "Enter" || e.key === " ")) {
                      e.preventDefault();
                      handleCardClick(card);
                    }
                  }}
                  title={
                    isLowData ? `${card.name} — Not Enough Data` : card.name
                  }
                  className={[
                    "group relative flex flex-col overflow-hidden rounded-xl border bg-[var(--surface-muted)]/60 p-1 transition-[border-color,box-shadow,opacity] duration-150 select-none",
                    ringClass,
                    clickable ? "cursor-pointer" : "cursor-default",
                    isMissedPick && animFinished ? "animate-card-shake" : "",
                  ].join(" ")}
                >
                  {/* Card Artwork — ALL post-pick info & Next Pick button sit cleanly ON TOP of the card */}
                  <div
                    className={[
                      "relative overflow-hidden rounded-[4.8%/3.4%] bg-stone-900",
                      card.foil ? "foil-shimmer" : "",
                    ].join(" ")}
                  >
                    <img
                      src={imgSrc}
                      alt={card.name}
                      className={[
                        "aspect-[488/680] w-full object-cover transition-[opacity,filter] duration-150",
                        isLowData && !isPickedUnrated
                          ? "opacity-40 grayscale-[45%]"
                          : "",
                      ].join(" ")}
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
                            img.src = `${imgSrc}${imgSrc.includes("?") ? "&" : "?"}r=1`;
                          }, 700);
                        }
                      }}
                    />

                    {/* Top-Left Foil & Alt-Art Treatment Badges */}
                    {(card.foil || card.treatment) && (
                      <div
                        className={[
                          "pointer-events-none absolute top-1.5 left-1.5 z-10 flex flex-wrap gap-1",
                          isLowData && !isPickedUnrated ? "opacity-50" : "",
                        ].join(" ")}
                      >
                        {card.foil && (
                          <span className="rounded bg-gradient-to-r from-[#2F71E3] via-cyan-300 to-fuchsia-400 px-1.5 py-0.5 text-[9px] font-black uppercase tracking-wider text-stone-950 shadow">
                            Foil
                          </span>
                        )}
                        {card.treatment && (
                          <span className="rounded bg-black/80 px-1.5 py-0.5 text-[9px] font-semibold text-white backdrop-blur-xs shadow">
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
                        className="absolute top-1.5 right-1.5 z-30 inline-flex items-center rounded-full bg-black/75 p-1 text-white backdrop-blur-xs hover:bg-black cursor-pointer"
                        title="Flip card"
                      >
                        <FlipHorizontal2 className="h-3.5 w-3.5" />
                      </button>
                    )}

                    {/* Not Enough Data Callout */}
                    {isLowData && !isPickedUnrated && (
                      <div className="pointer-events-none absolute inset-x-1.5 bottom-2 z-10 flex justify-center">
                        <span className="rounded-md bg-black/82 px-2 py-0.5 text-[10px] font-semibold tracking-wide text-slate-100 backdrop-blur-xs">
                          Not Enough Data
                        </span>
                      </div>
                    )}

                    {/* Hover "Pick Anyway" Button on Not Enough Data cards */}
                    {showPickAnyway && (
                      <div className="absolute inset-0 z-20 flex items-center justify-center bg-black/45 opacity-0 backdrop-blur-[1px] transition-opacity duration-150 group-hover:opacity-100 focus-within:opacity-100">
                        <button
                          type="button"
                          data-testid="pick-anyway-btn"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleCardClick(card, true);
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#2F71E3] px-3 py-1.5 text-[11px] font-extrabold text-white shadow-lg shadow-black/40 transition hover:bg-[#245EC4] cursor-pointer"
                        >
                          Pick Anyway
                        </button>
                      </div>
                    )}

                    {/* Post-Pick Overlay when user picked a Not Enough Data card via "Pick Anyway" */}
                    {isPickedUnrated && (
                      <div className="animate-overlay-up absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 bg-gradient-to-t from-black/92 via-black/75 to-black/45 px-2 text-center text-white">
                        <span className="rounded-full bg-slate-200/95 px-2.5 py-0.5 text-[11px] font-extrabold text-stone-950 shadow">
                          Not Enough Data
                        </span>
                        <button
                          type="button"
                          onClick={(e) => {
                            e.stopPropagation();
                            handleNextPick();
                          }}
                          className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#2F71E3] px-3 py-1.5 text-[11px] font-extrabold text-white shadow-lg shadow-[#2F71E3]/40 transition hover:bg-[#245EC4] cursor-pointer"
                        >
                          <span>
                            {cardsInPack.length <= 1
                              ? "Finish Pack"
                              : "Next Pick"}
                          </span>
                          <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                        </button>
                      </div>
                    )}

                    {/* Post-Pick Full On-Card Reveal Overlay */}
                    {evaluation && !isLowData && (
                      <div
                        className={[
                          "animate-overlay-up absolute inset-0 z-10 bg-gradient-to-t text-center text-white",
                          isPicked
                            ? "from-black/95 via-black/80 to-black/50"
                            : "from-black/95 via-black/70 to-transparent",
                        ].join(" ")}
                      >
                        {/* Centered Verdict + Next Pick block on the selected card (exact vertical center of card height) */}
                        {isPicked && (
                          <div className="absolute inset-0 z-20 flex flex-col items-center justify-center gap-1.5 px-2">
                            <span
                              className={[
                                "inline-flex items-center gap-1 rounded-full px-2.5 py-0.5 text-[11px] font-extrabold shadow",
                                evaluation.correct
                                  ? evaluation.withinMargin
                                    ? "bg-teal-500 text-stone-950"
                                    : "bg-emerald-500 text-stone-950"
                                  : "bg-rose-500 text-white",
                              ].join(" ")}
                            >
                              {evaluation.correct ? (
                                <CheckCircle2 className="h-3.5 w-3.5" />
                              ) : (
                                <XCircle className="h-3.5 w-3.5" />
                              )}
                              <span>
                                {evaluation.correct
                                  ? evaluation.withinMargin
                                    ? marginCallout
                                    : evaluation.colorFiltered && !isOverallBest
                                      ? "Best For You"
                                      : "Optimal Pick"
                                  : evaluation.offColor
                                    ? "Off-Color"
                                    : "Missed"}
                              </span>
                            </span>

                            <button
                              type="button"
                              onClick={(e) => {
                                e.stopPropagation();
                                handleNextPick();
                              }}
                              className="inline-flex items-center gap-1 whitespace-nowrap rounded-xl bg-[#2F71E3] px-3 py-1.5 text-[11px] font-extrabold text-white shadow-lg shadow-[#2F71E3]/40 transition hover:bg-[#245EC4] cursor-pointer"
                            >
                              <span>
                                {cardsInPack.length <= 1
                                  ? "Finish Pack"
                                  : "Next Pick"}
                              </span>
                              <ArrowRight className="h-3.5 w-3.5 shrink-0" />
                            </button>
                          </div>
                        )}

                        {/* Bottom Stat & Status Readout */}
                        <div className="pointer-events-none absolute inset-x-0 bottom-0 flex flex-col items-center px-2 pb-2.5">
                          <div className="mb-1 flex flex-wrap justify-center gap-1">
                            {/* Best Overall (shown separately when off-color from user's color identity) */}
                            {isOverallOnly && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-amber-400 px-1.5 py-0.5 text-[10px] font-extrabold text-stone-950 shadow">
                                <Crown className="h-3 w-3" /> #1 Overall
                              </span>
                            )}

                            {/* Best For You (in selected colors) or #1 Best (when Open or also #1 Overall) */}
                            {isBestForYou && !isPicked && (
                              <span className="inline-flex items-center gap-0.5 rounded-md bg-emerald-500 px-1.5 py-0.5 text-[10px] font-extrabold text-stone-950 shadow">
                                <Crown className="h-3 w-3" />{" "}
                                {evaluation.colorFiltered && !isOverallBest
                                  ? "Best For You"
                                  : "#1 Best"}
                              </span>
                            )}

                            {/* Margin callout based on your selected color identity */}
                            {!isBestForYou && !isPicked && isInMargin && (
                              <span className="rounded-md bg-teal-500/90 px-1.5 py-0.5 text-[10px] font-bold text-stone-950 shadow">
                                {marginCallout}
                              </span>
                            )}
                          </div>

                          {/* Animated primary stat (860ms count-up + settle) */}
                          <span
                            className={[
                              "font-mono text-2xl font-extrabold leading-none tracking-tight tabular-nums drop-shadow",
                              animFinished ? "animate-stat-settle" : "",
                              isBestForYou
                                ? "text-emerald-400"
                                : isOverallOnly
                                  ? "text-amber-300"
                                  : isMissedPick
                                    ? "text-rose-400"
                                    : "text-white",
                            ].join(" ")}
                          >
                            {formatMetric(animatedPrimaryVal, metric)}
                          </span>

                          {/* Secondary stat line */}
                          <span className="mt-1 font-mono text-[10px] text-slate-300">
                            {metric === "gihWr"
                              ? `ALSA ${formatMetric(secondaryVal, "alsa")}`
                              : `GIH ${formatMetric(secondaryVal, "gihWr")}`}
                          </span>
                        </div>
                      </div>
                    )}
                  </div>
                </div>
              );
            })}
          </div>
        )}
      </div>

      {/* MTGA-Style Live During-Draft Deck Builder */}
      <DraftDeckBuilder
        deckState={deckState}
        dataset={dataset}
        onDeckStateChange={setDeckState}
      />
    </div>
  );
}
