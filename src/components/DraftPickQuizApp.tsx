"use client";

import React, { useCallback, useEffect, useMemo, useState } from "react";
import {
  AlertCircle,
  ArrowLeftRight,
  CheckCircle2,
  Loader2,
  Moon,
  PackageOpen,
  Sparkles,
  Sun,
} from "lucide-react";
import { fetchCatalog, fetchSetDataset } from "@/lib/dataClient";
import type {
  Catalog,
  DraftFormat,
  GameMode,
  HistoryEntry,
  QuizMetric,
  SetDataset,
} from "@/lib/types";
import { DraftSimView } from "./DraftSimView";
import { HigherLowerView } from "./HigherLowerView";
import { PerformanceHistoryPanel } from "./PerformanceHistoryPanel";
import { SetSelectorBar } from "./SetSelectorBar";

function formatLastSynced(
  iso: string | null | undefined,
  nowMs: number
): string {
  if (!iso) return "Never";
  const diff = nowMs - Date.parse(iso);
  if (Number.isNaN(diff) || diff < 0) return "0m ago";
  const mins = Math.floor(diff / 60000);
  if (mins < 60) return `${mins}m ago`;
  const hrs = Math.floor(mins / 60);
  return `${hrs}h ago`;
}

export function DraftPickQuizApp() {
  const [darkMode, setDarkMode] = useState(true);
  const [nowMs, setNowMs] = useState(() => Date.now());

  // Data state
  const [catalog, setCatalog] = useState<Catalog | null>(null);
  const [selectedSetCode, setSelectedSetCode] = useState<string>("");
  const [datasetsByCode, setDatasetsByCode] = useState<
    Record<string, SetDataset>
  >({});
  const [loadingInitial, setLoadingInitial] = useState(true);
  const [loadingSetCode, setLoadingSetCode] = useState<string | null>(null);
  const [banner, setBanner] = useState<{
    type: "info" | "success" | "error";
    text: string;
  } | null>(null);

  // Quiz controls
  const [gameMode, setGameMode] = useState<GameMode>("higher-lower");
  const [format, setFormat] = useState<DraftFormat>("PremierDraft");
  const [metric, setMetric] = useState<QuizMetric>("gihWr");
  const [smartMode, setSmartMode] = useState<boolean>(false);

  // Per-configuration performance records (remembered in memory across mode/set switches until page refresh)
  const [recordsByConfig, setRecordsByConfig] = useState<
    Record<
      string,
      { entries: HistoryEntry[]; streak: number; bestStreak: number }
    >
  >({});

  const configKey = useMemo(() => {
    const setKey = selectedSetCode.toUpperCase() || "NONE";
    return gameMode === "higher-lower"
      ? `${gameMode}|${setKey}|${format}|${metric}|${smartMode ? "smart" : "std"}`
      : `${gameMode}|${setKey}|${format}|${metric}`;
  }, [gameMode, selectedSetCode, format, metric, smartMode]);

  const currentRecord = recordsByConfig[configKey] ?? {
    entries: [],
    streak: 0,
    bestStreak: 0,
  };

  // Sync theme state from DOM class on mount & keep "Last synced" ticker fresh
  useEffect(() => {
    const isDark = document.documentElement.classList.contains("dark");
    setDarkMode(isDark);
    const interval = setInterval(() => setNowMs(Date.now()), 30_000);
    return () => clearInterval(interval);
  }, []);

  const toggleTheme = useCallback(() => {
    setDarkMode((prev) => {
      const next = !prev;
      document.documentElement.classList.toggle("dark", next);
      try {
        localStorage.setItem("dpq-theme", next ? "dark" : "light");
      } catch {
        // ignore storage restrictions
      }
      return next;
    });
  }, []);

  const resetCurrentRecord = useCallback(() => {
    setRecordsByConfig((prev) => ({
      ...prev,
      [configKey]: { entries: [], streak: 0, bestStreak: 0 },
    }));
  }, [configKey]);

  const handleRecordResult = useCallback(
    (entry: HistoryEntry) => {
      setRecordsByConfig((prev) => {
        const existing = prev[configKey] ?? {
          entries: [],
          streak: 0,
          bestStreak: 0,
        };
        const nextStreak = entry.correct ? existing.streak + 1 : 0;
        return {
          ...prev,
          [configKey]: {
            entries: [entry, ...existing.entries],
            streak: nextStreak,
            bestStreak: Math.max(existing.bestStreak, nextStreak),
          },
        };
      });
    },
    [configKey]
  );

  // Load a specific set dataset (from memory -> static synced JSON)
  const loadSetDataset = useCallback(
    async (code: string) => {
      const upper = code.toUpperCase();
      if (datasetsByCode[upper]) {
        return datasetsByCode[upper];
      }

      setLoadingSetCode(upper);
      try {
        const version =
          catalog?.sets.find((s) => s.code.toUpperCase() === upper)
            ?.updatedAt || null;
        const staticData = await fetchSetDataset(upper, version);
        if (staticData) {
          setDatasetsByCode((prev) => ({ ...prev, [upper]: staticData }));
          return staticData;
        }
        setBanner({
          type: "error",
          text: `Data for ${upper} is not available yet.`,
        });
        return null;
      } catch (err) {
        const msg =
          err instanceof Error ? err.message : `Failed to load set ${upper}`;
        setBanner({ type: "error", text: msg });
        return null;
      } finally {
        setLoadingSetCode(null);
      }
    },
    [catalog, datasetsByCode]
  );

  // Initial boot: fetch latest catalog from static auto-synced feed and load newest set
  useEffect(() => {
    let cancelled = false;

    async function init() {
      setLoadingInitial(true);
      try {
        const cat = await fetchCatalog(true);
        if (cancelled) return;

        if (cat && cat.sets.length > 0) {
          setCatalog(cat);
          const defaultSet = cat.sets.find((s) => s.hasData) || cat.sets[0];
          setSelectedSetCode(defaultSet.code);

          const ds = await fetchSetDataset(
            defaultSet.code,
            defaultSet.updatedAt
          );
          if (!cancelled && ds) {
            setDatasetsByCode((prev) => ({
              ...prev,
              [defaultSet.code.toUpperCase()]: ds,
            }));
          }
        }
      } finally {
        if (!cancelled) setLoadingInitial(false);
      }
    }

    init();
    return () => {
      cancelled = true;
    };
  }, []);

  // Load dataset when selectedSetCode changes
  useEffect(() => {
    if (!selectedSetCode) return;
    const upper = selectedSetCode.toUpperCase();
    if (!datasetsByCode[upper]) {
      loadSetDataset(upper);
    }
  }, [selectedSetCode, datasetsByCode, loadSetDataset]);

  const activeDataset = selectedSetCode
    ? datasetsByCode[selectedSetCode.toUpperCase()] || null
    : null;

  const availableFormats = useMemo<DraftFormat[]>(() => {
    if (!activeDataset) return ["PremierDraft", "QuickDraft"];
    const fmts = (["PremierDraft", "QuickDraft"] as DraftFormat[]).filter(
      (f) =>
        activeDataset.ratings[f] &&
        Object.keys(activeDataset.ratings[f] || {}).length > 0
    );
    return fmts.length > 0 ? fmts : ["PremierDraft", "QuickDraft"];
  }, [activeDataset]);

  useEffect(() => {
    if (
      activeDataset &&
      availableFormats.length > 0 &&
      !availableFormats.includes(format)
    ) {
      setFormat(availableFormats[0]);
    }
  }, [activeDataset, availableFormats, format]);

  return (
    <div className="flex min-h-screen flex-col">
      {/* Main Content Container (No top banner — Title, Sets, and Modes live together in one unified control card) */}
      <main className="mx-auto flex w-full max-w-[1440px] flex-1 flex-col gap-4 px-4 py-4 sm:px-6 sm:py-5">
        {/* Status Toast Banner */}
        {banner && (
          <div
            className={[
              "flex items-center justify-between gap-3 rounded-xl border px-4 py-2.5 text-xs font-medium",
              banner.type === "error"
                ? "border-rose-500/35 bg-rose-500/10 text-rose-700 dark:text-rose-300"
                : banner.type === "success"
                  ? "border-emerald-500/35 bg-emerald-500/10 text-emerald-700 dark:text-emerald-300"
                  : "border-[#2F71E3]/35 bg-[#2F71E3]/10 text-[#245EC4] dark:text-[#6EA0F7]",
            ].join(" ")}
          >
            <div className="flex items-center gap-2">
              {banner.type === "error" ? (
                <AlertCircle className="h-4 w-4 shrink-0" />
              ) : banner.type === "success" ? (
                <CheckCircle2 className="h-4 w-4 shrink-0" />
              ) : (
                <Loader2 className="h-4 w-4 shrink-0 animate-spin" />
              )}
              <span>{banner.text}</span>
            </div>
            <button
              type="button"
              onClick={() => setBanner(null)}
              className="text-xs font-bold opacity-70 hover:opacity-100 cursor-pointer"
            >
              Dismiss
            </button>
          </div>
        )}

        {/* Top Row: Unified Control Card (Title + Set Selection + Game Mode Bar) | Compact Performance History */}
        <section className="grid grid-cols-1 items-stretch gap-3 lg:grid-cols-[1fr_340px] xl:grid-cols-[1fr_360px]">
          <div className="flex flex-col justify-between gap-3 rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-4 py-3.5 shadow-xs">
            {/* Row 1: Draft Pick Quiz Title + Theme Toggle */}
            <div className="flex flex-wrap items-center justify-between gap-2.5">
              <div className="flex items-center gap-2.5">
                <div className="flex h-8 w-8 items-center justify-center rounded-lg bg-[#2F71E3] font-mono text-xs font-black text-white shadow-sm shadow-[#2F71E3]/25">
                  DQ
                </div>
                <h1 className="text-base font-extrabold tracking-tight sm:text-lg">
                  Draft Pick Quiz
                </h1>
              </div>

              <div className="flex flex-wrap items-center gap-2">
                <button
                  type="button"
                  onClick={toggleTheme}
                  aria-label="Toggle light and dark mode"
                  title={
                    darkMode ? "Switch to light mode" : "Switch to dark mode"
                  }
                  className="flex h-8 w-8 items-center justify-center rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text)] transition hover:border-[#2F71E3] cursor-pointer"
                >
                  {darkMode ? (
                    <Sun className="h-4 w-4 text-[#6EA0F7]" />
                  ) : (
                    <Moon className="h-4 w-4 text-slate-700" />
                  )}
                </button>
              </div>
            </div>

            <div className="h-px bg-[var(--border)]" />

            {/* Row 2: Set Selection Bar sitting right on top of the Game Mode Bar */}
            <SetSelectorBar
              sets={catalog?.sets || []}
              selectedCode={selectedSetCode}
              onSelectSet={(code) => setSelectedSetCode(code)}
              loadingSetCode={loadingSetCode}
            />

            {/* Row 3: Game Mode, Format, Metric & Smart Mode Selection Bar (with hover tooltips) */}
            <div className="flex flex-wrap items-center gap-2.5">
              {/* Game Mode Switcher */}
              <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                <div className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={() => setGameMode("higher-lower")}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                      gameMode === "higher-lower"
                        ? "bg-[#2F71E3] text-white shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]",
                    ].join(" ")}
                  >
                    <ArrowLeftRight className="h-3.5 w-3.5" />
                    <span>Higher / Lower</span>
                  </button>
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-full left-0 z-40 mt-2 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                  >
                    Compare two random cards from packs and pick the stronger
                    one.
                  </div>
                </div>

                <div className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={() => setGameMode("draft-sim")}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-lg px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                      gameMode === "draft-sim"
                        ? "bg-[#2F71E3] text-white shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]",
                    ].join(" ")}
                  >
                    <PackageOpen className="h-3.5 w-3.5" />
                    <span>Draft Simulator</span>
                  </button>
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-full left-0 z-40 mt-2 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                  >
                    Draft through a simulated 8-seat pod and pick the best card
                    in each pack.
                  </div>
                </div>
              </div>

              {/* Format Selector (Premier Draft / Quick Draft) */}
              <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                {(
                  [
                    {
                      id: "PremierDraft",
                      label: "Premier Draft",
                      tip: "Human-drafted Best-of-1 Premier Draft stats.",
                    },
                    {
                      id: "QuickDraft",
                      label: "Quick Draft",
                      tip: "Bot-drafted Best-of-1 Quick Draft stats.",
                    },
                  ] as const
                ).map((fmt) => {
                  const supported = availableFormats.includes(fmt.id);
                  return (
                    <div key={fmt.id} className="group/tip relative inline-flex">
                      <button
                        type="button"
                        disabled={!supported}
                        onClick={() => setFormat(fmt.id)}
                        className={[
                          "rounded-lg px-3 py-1.5 text-xs font-semibold transition",
                          format === fmt.id
                            ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                            : "text-[var(--text-muted)] hover:text-[var(--text)]",
                          !supported
                            ? "cursor-not-allowed opacity-40"
                            : "cursor-pointer",
                        ].join(" ")}
                      >
                        {fmt.label}
                      </button>
                      <div
                        role="tooltip"
                        className="pointer-events-none absolute top-full left-1/2 z-40 mt-2 w-52 -translate-x-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                      >
                        {supported
                          ? fmt.tip
                          : `${fmt.label} data isn't available for ${selectedSetCode}.`}
                      </div>
                    </div>
                  );
                })}
              </div>

              {/* Metric Toggle (Winrate in Hand vs ALSA) */}
              <div className="inline-flex rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] p-1">
                <div className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={() => setMetric("gihWr")}
                    className={[
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                      metric === "gihWr"
                        ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]",
                    ].join(" ")}
                  >
                    Winrate in Hand
                  </button>
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-full left-1/2 z-40 mt-2 w-60 -translate-x-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                  >
                    Game-in-Hand win rate (opening hand or drawn). Picks within
                    1% count as correct.
                  </div>
                </div>

                <div className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={() => setMetric("alsa")}
                    className={[
                      "rounded-lg px-3 py-1.5 text-xs font-semibold transition cursor-pointer",
                      metric === "alsa"
                        ? "bg-[var(--surface)] text-[var(--text)] shadow-xs"
                        : "text-[var(--text-muted)] hover:text-[var(--text)]",
                    ].join(" ")}
                  >
                    ALSA
                  </button>
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-full left-1/2 z-40 mt-2 w-60 -translate-x-1/2 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                  >
                    Average Last Seen At — lower ALSA is better. Picks within
                    .5 count as correct.
                  </div>
                </div>
              </div>

              {/* Smart Mode Toggle (Higher/Lower) */}
              {gameMode === "higher-lower" && (
                <div className="group/tip relative inline-flex">
                  <button
                    type="button"
                    onClick={() => setSmartMode((s) => !s)}
                    aria-pressed={smartMode}
                    className={[
                      "inline-flex items-center gap-1.5 rounded-xl border px-3 py-1.5 text-xs font-bold transition cursor-pointer",
                      smartMode
                        ? "border-[#2F71E3] bg-[#2F71E3]/15 text-[#245EC4] dark:text-[#6EA0F7]"
                        : "border-[var(--border)] bg-[var(--surface-muted)] text-[var(--text-muted)] hover:border-[#2F71E3]/50 hover:text-[var(--text)]",
                    ].join(" ")}
                  >
                    <Sparkles className="h-3.5 w-3.5" />
                    <span>Smart Mode</span>
                    <span className="font-mono text-[10px] opacity-80">
                      {smartMode ? "ON" : "OFF"}
                    </span>
                  </button>
                  <div
                    role="tooltip"
                    className="pointer-events-none absolute top-full right-0 z-40 mt-2 w-56 rounded-lg border border-[var(--border-strong)] bg-[var(--surface)] px-2.5 py-1.5 text-left text-[11px] font-medium leading-snug text-[var(--text)] opacity-0 shadow-lg transition-opacity duration-150 group-hover/tip:opacity-100"
                  >
                    Pairs cards within 5% Winrate or 2.0 ALSA of each other for
                    closer decisions.
                  </div>
                </div>
              )}
            </div>
          </div>

          <PerformanceHistoryPanel
            entries={currentRecord.entries}
            streak={currentRecord.streak}
            bestStreak={currentRecord.bestStreak}
            onReset={resetCurrentRecord}
          />
        </section>

        {/* Full-Width Card Viewer Panel */}
        <section className="w-full flex-1">
          {loadingInitial || (!activeDataset && loadingSetCode) ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-24 text-center">
              <Loader2 className="h-8 w-8 animate-spin text-[#2F71E3]" />
              <p className="mt-3 text-sm font-semibold">
                Loading {loadingSetCode || "set"}...
              </p>
            </div>
          ) : !activeDataset ? (
            <div className="flex flex-col items-center justify-center rounded-2xl border border-[var(--border)] bg-[var(--surface)] px-6 py-20 text-center">
              <p className="text-base font-bold">No set data available yet</p>
              <p className="mt-1 text-sm text-[var(--text-muted)]">
                Set data syncs automatically every 12 hours. Refresh once the
                initial data sync has completed.
              </p>
            </div>
          ) : gameMode === "higher-lower" ? (
            <HigherLowerView
              dataset={activeDataset}
              format={format}
              metric={metric}
              smartMode={smartMode}
              roundNumber={currentRecord.entries.length + 1}
              onRecordResult={handleRecordResult}
            />
          ) : (
            <DraftSimView
              dataset={activeDataset}
              format={format}
              metric={metric}
              onRecordResult={handleRecordResult}
              onStartFreshDraft={resetCurrentRecord}
            />
          )}
        </section>
      </main>

      {/* Compact Attribution Footer */}
      <footer className="mt-auto border-t border-[var(--border)] py-3 text-center text-[11px] text-[var(--text-muted)]">
        <div className="mx-auto flex max-w-[1440px] flex-wrap items-center justify-center gap-x-3 gap-y-1 px-4">
          <span>
            Data courtesy of{" "}
            <a
              href="https://www.17lands.com"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline decoration-dotted hover:text-[var(--text)]"
            >
              17Lands
            </a>
          </span>
          {catalog?.lastPullAt && (
            <>
              <span>·</span>
              <span
                title={`Last synced: ${new Date(catalog.lastPullAt).toLocaleString()}`}
              >
                Last synced {formatLastSynced(catalog.lastPullAt, nowMs)}
              </span>
            </>
          )}
          <span>·</span>
          <span>
            Cards via{" "}
            <a
              href="https://scryfall.com"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline decoration-dotted hover:text-[var(--text)]"
            >
              Scryfall
            </a>
          </span>
          <span>·</span>
          <span>
            Pack data via{" "}
            <a
              href="https://mtgjson.com"
              target="_blank"
              rel="noreferrer"
              className="font-semibold underline decoration-dotted hover:text-[var(--text)]"
            >
              MTGJSON
            </a>
          </span>
          <span>·</span>
          <span>Not affiliated with or endorsed by 17Lands or Wizards of the Coast.</span>
        </div>
      </footer>
    </div>
  );
}
