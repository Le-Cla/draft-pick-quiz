"use client";

import React from "react";
import { Flame, History, Target, Trophy } from "lucide-react";
import type { HistoryEntry } from "@/lib/types";

interface PerformanceHistoryPanelProps {
  entries: HistoryEntry[];
  streak: number;
  bestStreak: number;
  onReset: () => void;
}

export function PerformanceHistoryPanel({
  entries,
  streak,
  bestStreak,
  onReset,
}: PerformanceHistoryPanelProps) {
  const total = entries.length;
  const correctCount = entries.filter((e) => e.correct).length;
  const accuracy = total > 0 ? Math.round((correctCount / total) * 100) : null;

  return (
    <aside className="flex flex-col rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-xs">
      {/* Compact Header */}
      <div className="flex items-center justify-between border-b border-[var(--border)] px-3.5 py-2.5">
        <div className="flex items-center gap-2">
          <History className="h-4 w-4 text-[#2F71E3] dark:text-[#6EA0F7]" />
          <h2 className="text-xs font-bold tracking-tight sm:text-sm">
            Performance History
          </h2>
        </div>
        {total > 0 && (
          <button
            type="button"
            onClick={onReset}
            className="text-xs font-medium text-[var(--text-muted)] transition-colors hover:text-[var(--text)] cursor-pointer"
          >
            Clear
          </button>
        )}
      </div>

      {/* 3 KPI Tiles Only */}
      <div className="grid flex-1 grid-cols-3 items-center gap-2 p-3">
        <div className="flex h-full flex-col justify-center rounded-xl bg-[var(--surface-muted)] px-2.5 py-2.5 text-center">
          <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <Target className="h-3 w-3 text-emerald-500" />
            <span>Accuracy</span>
          </div>
          <div className="mt-1 font-mono text-lg font-bold sm:text-xl">
            {accuracy !== null ? `${accuracy}%` : "—"}
          </div>
          <div className="font-mono text-[10px] text-[var(--text-muted)]">
            {correctCount}/{total}
          </div>
        </div>

        <div className="flex h-full flex-col justify-center rounded-xl bg-[var(--surface-muted)] px-2.5 py-2.5 text-center">
          <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <Flame className="h-3 w-3 text-[#2F71E3] dark:text-[#6EA0F7]" />
            <span>Streak</span>
          </div>
          <div className="mt-1 font-mono text-lg font-bold sm:text-xl">
            {streak}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">current</div>
        </div>

        <div className="flex h-full flex-col justify-center rounded-xl bg-[var(--surface-muted)] px-2.5 py-2.5 text-center">
          <div className="flex items-center justify-center gap-1 text-[11px] font-medium text-[var(--text-muted)]">
            <Trophy className="h-3 w-3 text-[#2F71E3] dark:text-[#6EA0F7]" />
            <span>Best</span>
          </div>
          <div className="mt-1 font-mono text-lg font-bold sm:text-xl">
            {bestStreak}
          </div>
          <div className="text-[10px] text-[var(--text-muted)]">session</div>
        </div>
      </div>
    </aside>
  );
}
