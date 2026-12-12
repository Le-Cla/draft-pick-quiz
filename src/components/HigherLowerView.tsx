"use client";

import React, { useCallback, useEffect, useRef, useState } from "react";
import {
  ArrowRight,
  Check,
  CheckCircle2,
  FlipHorizontal2,
  X,
  XCircle,
} from "lucide-react";
import {
  drawHigherLowerPair,
  formatMetric,
  getEligibleHigherLowerPool,
  gradeHigherLower,
  type HigherLowerPair,
  type HigherLowerResult,
} from "@/lib/quizLogic";
import type { DraftFormat, HistoryEntry, QuizMetric, SetDataset } from "@/lib/types";
import { CardArtImage } from "./CardArtImage";

interface HigherLowerViewProps {
  dataset: SetDataset;
  format: DraftFormat;
  metric: QuizMetric;
  smartMode: boolean;
  roundNumber: number;
  onRecordResult: (entry: HistoryEntry) => void;
}

const ANIMATION_MS = 860;
const PAUSE_AFTER_ANIM_MS = 1750;
const EXIT_MS = 220;

export function HigherLowerView({
  dataset,
  format,
  metric,
  smartMode,
  roundNumber,
  onRecordResult,
}: HigherLowerViewProps) {
  const [pair, setPair] = useState<HigherLowerPair | null>(null);
  const [pairId, setPairId] = useState(0);
  const [result, setResult] = useState<HigherLowerResult | null>(null);
  const [autoNext, setAutoNext] = useState(true);
  const [animValues, setAnimValues] = useState<{ left: number; right: number }>({
    left: 0,
    right: 0,
  });
  const [animFinished, setAnimFinished] = useState(false);
  const [isExiting, setIsExiting] = useState(false);
  const [flipped, setFlipped] = useState<{ left: boolean; right: boolean }>({
    left: false,
    right: false,
  });

  const rafRef = useRef<number | null>(null);
  const pauseTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const exitTimerRef = useRef<ReturnType<typeof setTimeout> | null>(null);
  const prevKeysRef = useRef<[string, string] | null>(null);
  const autoNextRef = useRef(autoNext);

  useEffect(() => {
    autoNextRef.current = autoNext;
  }, [autoNext]);

  const clearTimers = useCallback(() => {
    if (rafRef.current !== null) {
      cancelAnimationFrame(rafRef.current);
      rafRef.current = null;
    }
    if (pauseTimerRef.current !== null) {
      clearTimeout(pauseTimerRef.current);
      pauseTimerRef.current = null;
    }
    if (exitTimerRef.current !== null) {
      clearTimeout(exitTimerRef.current);
      exitTimerRef.current = null;
    }
  }, []);

  const dealImmediate = useCallback(() => {
    clearTimers();
    const next = drawHigherLowerPair(
      dataset,
      format,
      metric,
      smartMode,
      prevKeysRef.current
    );
    if (next) {
      prevKeysRef.current = [next.left.card.key, next.right.card.key];
    }
    setPair(next);
    setPairId((n) => n + 1);
    setResult(null);
    setAnimFinished(false);
    setIsExiting(false);
    setAnimValues({ left: 0, right: 0 });
    setFlipped({ left: false, right: false });
  }, [clearTimers, dataset, format, metric, smartMode]);

  const transitionToNextPair = useCallback(() => {
    clearTimers();
    setIsExiting(true);
    exitTimerRef.current = setTimeout(() => {
      dealImmediate();
    }, EXIT_MS);
  }, [clearTimers, dealImmediate]);

  // Reset & deal a fresh pair whenever dataset/format/metric/smartMode changes
  useEffect(() => {
    prevKeysRef.current = null;
    dealImmediate();
    return clearTimers;
  }, [dealImmediate, clearTimers]);

  // React to toggling Autonext while a result is already revealed
  useEffect(() => {
    if (!result || !animFinished || isExiting) return;
    if (!autoNext) {
      if (pauseTimerRef.current !== null) {
        clearTimeout(pauseTimerRef.current);
        pauseTimerRef.current = null;
      }
    } else if (pauseTimerRef.current === null) {
      pauseTimerRef.current = setTimeout(() => {
        transitionToNextPair();
      }, PAUSE_AFTER_ANIM_MS);
    }
  }, [autoNext, result, animFinished, isExiting, transitionToNextPair]);

  const handleChoose = useCallback(
    (side: "left" | "right") => {
      if (!pair || result || isExiting) return;
      clearTimers();

      const graded = gradeHigherLower(pair, side, metric);
      setResult(graded);
      setAnimFinished(false);

      const picked = side === "left" ? pair.left : pair.right;
      const other = side === "left" ? pair.right : pair.left;
      const best = graded.winnerSide === "right" ? pair.right : pair.left;

      onRecordResult({
        id: `hl-${Date.now()}-${Math.random().toString(36).slice(2, 6)}`,
        roundLabel: `Round ${roundNumber}`,
        correct: graded.correct,
        withinMargin: graded.withinMargin,
        pickedName: picked.card.name,
        pickedValue: picked.value,
        bestName: best.card.name,
        bestValue: best.value,
        otherName: other.card.name,
        otherValue: other.value,
        delta: graded.delta,
      });

      const targetLeft = pair.left.value;
      const targetRight = pair.right.value;
      const startTime = performance.now();

      const step = (now: number) => {
        const elapsed = now - startTime;
        const t = Math.min(1, elapsed / ANIMATION_MS);
        // Smooth cubic ease-out over 860ms
        const eased = 1 - Math.pow(1 - t, 3);
        setAnimValues({
          left: targetLeft * eased,
          right: targetRight * eased,
        });

        if (t < 1) {
          rafRef.current = requestAnimationFrame(step);
        } else {
          rafRef.current = null;
          setAnimValues({ left: targetLeft, right: targetRight });
          setAnimFinished(true);
          if (autoNextRef.current) {
            pauseTimerRef.current = setTimeout(() => {
              transitionToNextPair();
            }, PAUSE_AFTER_ANIM_MS);
          }
        }
      };

      rafRef.current = requestAnimationFrame(step);
    },
    [
      pair,
      result,
      isExiting,
      clearTimers,
      metric,
      onRecordResult,
      roundNumber,
      transitionToNextPair,
    ]
  );

  // Keyboard shortcuts: Left/1, Right/2, Space/Enter for next
  useEffect(() => {
    const onKeyDown = (e: KeyboardEvent) => {
      if (
        e.target instanceof HTMLInputElement ||
        e.target instanceof HTMLTextAreaElement
      ) {
        return;
      }
      if (!result && !isExiting) {
        if (e.key === "ArrowLeft" || e.key === "1") {
          e.preventDefault();
          handleChoose("left");
        } else if (e.key === "ArrowRight" || e.key === "2") {
          e.preventDefault();
          handleChoose("right");
        }
      } else if (result && !isExiting && (e.key === " " || e.key === "Enter")) {
        e.preventDefault();
        transitionToNextPair();
      }
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [result, isExiting, handleChoose, transitionToNextPair]);

  const poolCount = getEligibleHigherLowerPool(dataset, format, metric).length;

  if (!pair || poolCount < 2) {
    return (
      <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-16 text-center">
        <p className="text-base font-semibold">Not Enough Data</p>
        <p className="mt-1.5 max-w-md text-sm text-[var(--text-muted)]">
          Try selecting another set or format.
        </p>
      </div>
    );
  }

  const promptText =
    metric === "gihWr"
      ? "Click the card with the higher Winrate in Hand."
      : "Click the card with the lower ALSA.";

  const marginCallout =
    metric === "gihWr" ? "Within 1% Margin" : "Within .5 Margin";

  const renderCard = (side: "left" | "right") => {
    const entry = side === "left" ? pair.left : pair.right;
    const isFlipped = side === "left" ? flipped.left : flipped.right;
    const displayVal = side === "left" ? animValues.left : animValues.right;
    const imgSrc =
      isFlipped && entry.card.backImageUrl
        ? entry.card.backImageUrl
        : entry.card.imageUrl;

    const isPicked = result?.pickedSide === side;
    const isWinner =
      result !== null &&
      (result.winnerSide === side ||
        result.winnerSide === "tie" ||
        (isPicked && result.correct));
    const isMissedPick = result !== null && isPicked && !result.correct;

    // Zero scale/layout shifts on card wrapper: purely border + ring + shadow transitions
    let frameClass =
      "border-[var(--border)] hover:border-[#2F71E3] hover:shadow-xl hover:shadow-[#2F71E3]/15";
    if (result) {
      if (isPicked && result.correct) {
        frameClass = result.withinMargin
          ? "border-teal-500 ring-2 ring-teal-500/45 shadow-xl shadow-teal-500/15"
          : "border-emerald-500 ring-2 ring-emerald-500/45 shadow-xl shadow-emerald-500/15";
      } else if (isMissedPick) {
        frameClass =
          "border-rose-500 ring-2 ring-rose-500/45 shadow-xl shadow-rose-500/15";
      } else if (result.winnerSide === side) {
        frameClass = "border-emerald-500/80 ring-2 ring-emerald-500/25";
      } else {
        frameClass = "border-[var(--border)] opacity-75";
      }
    }

    const animClass = isExiting
      ? "animate-hl-exit"
      : isMissedPick && animFinished
        ? "animate-card-shake"
        : side === "left"
          ? "animate-hl-enter-left"
          : "animate-hl-enter-right";

    return (
      <div
        key={`${pairId}-${side}`}
        role="button"
        tabIndex={result ? -1 : 0}
        onClick={() => !result && handleChoose(side)}
        onKeyDown={(e) => {
          if (!result && (e.key === "Enter" || e.key === " ")) {
            e.preventDefault();
            handleChoose(side);
          }
        }}
        className={[
          "group relative mx-auto flex w-full max-w-[330px] flex-col items-center rounded-2xl border bg-[var(--surface-muted)]/55 p-3 transition-[border-color,box-shadow,opacity] duration-200 select-none sm:p-3.5",
          result ? "cursor-default" : "cursor-pointer",
          frameClass,
          animClass,
        ].join(" ")}
      >
        {/* Pure Card Artwork — ALL verdicts & stats sit cleanly ON TOP of the card */}
        <div className="relative w-full overflow-hidden rounded-[4.75%/3.4%] bg-stone-900 shadow-md">
          <CardArtImage
            src={imgSrc}
            alt={entry.card.name}
            className="aspect-[488/680] w-full object-cover"
          />

          {/* Flip button for double-faced cards */}
          {entry.card.backImageUrl && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                setFlipped((prev) => ({ ...prev, [side]: !prev[side] }));
              }}
              title="Flip card"
              className="absolute top-2.5 right-2.5 z-20 inline-flex items-center gap-1 rounded-full bg-black/75 px-2.5 py-1 text-[11px] font-semibold text-white backdrop-blur-xs transition hover:bg-black cursor-pointer"
            >
              <FlipHorizontal2 className="h-3.5 w-3.5" />
              <span>Flip</span>
            </button>
          )}

          {/* Animated Stat + On-Card Verdict Overlay (+ Centered Next button when Autonext is OFF) */}
          {result && (
            <div className="animate-overlay-up absolute inset-0 z-10 flex flex-col justify-between bg-gradient-to-t from-black/95 via-black/70 to-black/30 p-4 text-center text-white">
              {/* Top On-Card Verdict Pill */}
              <div className="flex justify-center pt-1">
                {isPicked ? (
                  <span
                    className={[
                      "inline-flex items-center gap-1.5 rounded-full px-3.5 py-1 text-xs font-extrabold shadow-md",
                      result.correct
                        ? result.withinMargin
                          ? "bg-teal-500 text-stone-950"
                          : "bg-emerald-500 text-stone-950"
                        : "bg-rose-500 text-white",
                    ].join(" ")}
                  >
                    {result.correct ? (
                      <CheckCircle2 className="h-3.5 w-3.5" />
                    ) : (
                      <XCircle className="h-3.5 w-3.5" />
                    )}
                    <span>
                      {result.correct
                        ? result.withinMargin
                          ? `Correct · ${marginCallout}`
                          : "Correct"
                        : "Incorrect"}
                    </span>
                  </span>
                ) : result.winnerSide === side ? (
                  <span className="rounded-full bg-emerald-500/90 px-3 py-1 text-xs font-extrabold text-stone-950 shadow-md">
                    {metric === "gihWr" ? "Higher" : "Lower ALSA"}
                  </span>
                ) : (
                  <span />
                )}
              </div>

              {/* Vertically centered Next button on the selected card when Autonext is OFF */}
              {isPicked && !autoNext && !isExiting && (
                <div className="absolute inset-0 z-20 flex items-center justify-center">
                  <button
                    type="button"
                    onClick={(e) => {
                      e.stopPropagation();
                      transitionToNextPair();
                    }}
                    className="inline-flex items-center gap-1.5 rounded-xl bg-[#2F71E3] px-4 py-2 text-xs font-extrabold text-white shadow-lg shadow-[#2F71E3]/45 transition hover:bg-[#245EC4] cursor-pointer"
                  >
                    <span>Next</span>
                    <ArrowRight className="h-3.5 w-3.5" />
                  </button>
                </div>
              )}

              {/* Bottom Stat Readout */}
              <div className="flex flex-col items-center pb-1">
                <span className="text-[11px] font-semibold uppercase tracking-widest text-slate-300">
                  {metric === "gihWr" ? "Winrate in Hand" : "ALSA"}
                </span>
                <span
                  className={[
                    "mt-1 font-mono text-4xl font-extrabold tracking-tight tabular-nums drop-shadow sm:text-5xl",
                    animFinished ? "animate-stat-settle" : "",
                    isWinner
                      ? "text-emerald-400"
                      : isPicked
                        ? "text-rose-400"
                        : "text-white",
                  ].join(" ")}
                >
                  {formatMetric(displayVal, metric)}
                </span>

                <div className="mt-2 font-mono text-xs text-slate-300">
                  {metric === "gihWr"
                    ? `ALSA ${formatMetric(entry.rating.alsa, "alsa")}`
                    : `GIH WR ${formatMetric(entry.rating.gihWr, "gihWr")}`}
                </div>
              </div>
            </div>
          )}
        </div>
      </div>
    );
  };

  return (
    <div
      data-testid="higher-lower-frame"
      className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs"
    >
      {/* Header row with locked height + Autonext toggle (Smart Mode style) & Next button on the top right */}
      <div className="flex min-h-[56px] flex-wrap items-center justify-between gap-3 border-b border-[var(--border)] px-5 py-3">
        <h2 className="text-base font-bold tracking-tight">{promptText}</h2>

        <div className="flex items-center gap-2.5">
          <div className="group/tip relative inline-flex">
            <button
              type="button"
              onClick={() => setAutoNext((a) => !a)}
              aria-pressed={autoNext}
              className={[
                "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                autoNext
                  ? "border-[#2F71E3] bg-[#2F71E3]/15 text-[#245EC4] dark:text-[#6EA0F7]"
                  : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:border-[#2F71E3]/50 hover:text-[var(--text)]",
              ].join(" ")}
            >
              <span>Autonext</span>
              <span className="font-mono text-[10px] opacity-80">
                {autoNext ? "ON" : "OFF"}
              </span>
            </button>
            <div
              role="tooltip"
              className="pointer-events-none absolute top-full right-0 z-40 mt-2 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
            >
              Automatically advances to the next pair after a brief pause. Turn
              off to advance manually.
            </div>
          </div>

          <button
            type="button"
            onClick={transitionToNextPair}
            disabled={!result || isExiting}
            aria-hidden={!result || isExiting}
            tabIndex={result && !isExiting ? 0 : -1}
            className={[
              "inline-flex items-center gap-1.5 rounded-lg bg-[#2F71E3] px-3.5 py-1.5 text-xs font-bold text-white transition hover:bg-[#245EC4]",
              result && !isExiting
                ? "opacity-100 cursor-pointer"
                : "invisible pointer-events-none opacity-0",
            ].join(" ")}
          >
            <span>Next</span>
            <ArrowRight className="h-3.5 w-3.5" />
          </button>
        </div>
      </div>

      {/* 2-Card Comparison Arena — Fixed geometry, zero frame scaling */}
      <div className="relative mx-auto w-full max-w-4xl overflow-hidden px-4 py-6 sm:px-8 sm:py-8">
        <div className="grid grid-cols-1 items-center gap-5 md:grid-cols-[1fr_56px_1fr] md:gap-8">
          {renderCard("left")}

          {/* Fixed 56x56 Center VS / Animated Verdict Emblem */}
          <div className="mx-auto flex h-14 w-14 shrink-0 items-center justify-center">
            {!result || !animFinished ? (
              <div
                key={`vs-${pairId}`}
                className="flex h-14 w-14 items-center justify-center rounded-full border-2 border-[var(--border-strong)] bg-[var(--surface-muted)] font-mono text-xs font-black tracking-widest text-[var(--text-muted)] shadow-sm"
              >
                VS
              </div>
            ) : result.correct ? (
              <div
                key={`ok-${pairId}`}
                className={[
                  "animate-vs-pop flex h-14 w-14 items-center justify-center rounded-full text-white shadow-lg",
                  result.withinMargin
                    ? "bg-teal-500 shadow-teal-500/35"
                    : "bg-emerald-500 shadow-emerald-500/35",
                ].join(" ")}
                aria-label="Correct"
              >
                <Check className="h-7 w-7 stroke-[3]" />
              </div>
            ) : (
              <div
                key={`no-${pairId}`}
                className="animate-vs-pop flex h-14 w-14 items-center justify-center rounded-full bg-rose-500 text-white shadow-lg shadow-rose-500/35"
                aria-label="Incorrect"
              >
                <X className="h-7 w-7 stroke-[3]" />
              </div>
            )}
          </div>

          {renderCard("right")}
        </div>
      </div>

      {/* Smooth pause countdown strip (fixed h-1.5 height always reserved) */}
      <div className="h-1.5 w-full overflow-hidden rounded-b-2xl bg-[var(--surface-muted)]">
        {result && animFinished && !isExiting && autoNext && (
          <div
            className="animate-progress-shrink h-full w-full bg-[#2F71E3]"
            style={
              {
                "--pause-ms": `${PAUSE_AFTER_ANIM_MS}ms`,
              } as React.CSSProperties
            }
          />
        )}
      </div>
    </div>
  );
}
