"use client";

import React, { useEffect, useMemo, useState } from "react";
import { ChevronDown, Search, X } from "lucide-react";
import type { CatalogSet } from "@/lib/types";

interface SetSelectorBarProps {
  sets: CatalogSet[];
  selectedCode: string;
  onSelectSet: (code: string) => void;
  loadingSetCode: string | null;
  rightSlot?: React.ReactNode;
}

function SetBubble({
  set,
  active,
  loading,
  onClick,
}: {
  set: CatalogSet;
  active: boolean;
  loading?: boolean;
  onClick: () => void;
}) {
  return (
    <button
      type="button"
      onClick={onClick}
      title={`${set.name} (${set.releasedAt})`}
      className={[
        "group inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-all duration-150 cursor-pointer",
        active
          ? "border-[#2F71E3] bg-[#2F71E3] text-white shadow-sm shadow-[#2F71E3]/25"
          : "border-[var(--border)] bg-[var(--surface)] text-[var(--text)] hover:border-[#2F71E3]/60 hover:bg-[var(--surface-muted)]",
        loading ? "opacity-70" : "",
      ].join(" ")}
    >
      <img
        src={set.iconSvgUri}
        alt={`${set.code} icon`}
        className={[
          "h-4 w-4 shrink-0 object-contain transition-transform group-hover:scale-110",
          active ? "brightness-0 invert" : "dark:invert",
        ].join(" ")}
        loading="lazy"
      />
      <span className="font-mono tracking-wide">{set.code}</span>
    </button>
  );
}

export function SetSelectorBar({
  sets,
  selectedCode,
  onSelectSet,
  loadingSetCode,
  rightSlot,
}: SetSelectorBarProps) {
  const [modalOpen, setModalOpen] = useState(false);
  const [search, setSearch] = useState("");

  useEffect(() => {
    if (!modalOpen) return;
    const onKeyDown = (e: KeyboardEvent) => {
      if (e.key === "Escape") setModalOpen(false);
    };
    window.addEventListener("keydown", onKeyDown);
    return () => window.removeEventListener("keydown", onKeyDown);
  }, [modalOpen]);

  // Past 3 Standard paper sets (catalog is already sorted newest -> oldest)
  const topThreeSets = useMemo(() => sets.slice(0, 3), [sets]);

  const activeSetOutsideTopThree = useMemo(() => {
    const upper = selectedCode.toUpperCase();
    if (topThreeSets.some((s) => s.code.toUpperCase() === upper)) return null;
    return sets.find((s) => s.code.toUpperCase() === upper) || null;
  }, [sets, topThreeSets, selectedCode]);

  // Group all sets by release year (newest year first)
  const groupedByYear = useMemo(() => {
    const q = search.trim().toLowerCase();
    const filtered = q
      ? sets.filter(
          (s) =>
            s.code.toLowerCase().includes(q) ||
            s.name.toLowerCase().includes(q) ||
            String(s.releaseYear).includes(q)
        )
      : sets;

    const map = new Map<number, CatalogSet[]>();
    for (const s of filtered) {
      const year = s.releaseYear || Number(s.releasedAt.slice(0, 4)) || 2020;
      const list = map.get(year) || [];
      list.push(s);
      map.set(year, list);
    }

    return [...map.entries()].sort((a, b) => b[0] - a[0]);
  }, [sets, search]);

  return (
    <>
      <div className="flex flex-wrap items-center justify-between gap-3">
        <div className="flex flex-wrap items-center gap-2">
          <span className="mr-1 text-xs font-semibold uppercase tracking-wider text-[var(--text-muted)]">
            Set
          </span>

          {topThreeSets.map((set) => (
            <SetBubble
              key={set.code}
              set={set}
              active={set.code.toUpperCase() === selectedCode.toUpperCase()}
              loading={loadingSetCode?.toUpperCase() === set.code.toUpperCase()}
              onClick={() => onSelectSet(set.code)}
            />
          ))}

          {activeSetOutsideTopThree && (
            <>
              <span className="mx-0.5 text-[var(--border-strong)]">•</span>
              <SetBubble
                set={activeSetOutsideTopThree}
                active={true}
                loading={
                  loadingSetCode?.toUpperCase() ===
                  activeSetOutsideTopThree.code.toUpperCase()
                }
                onClick={() => setModalOpen(true)}
              />
            </>
          )}

          <button
            type="button"
            onClick={() => setModalOpen(true)}
            className="inline-flex items-center gap-1.5 rounded-full border border-dashed border-[var(--border-strong)] bg-[var(--surface-muted)] px-3.5 py-1.5 text-sm font-medium text-[var(--text)] transition-colors hover:border-[#2F71E3] hover:text-[#2F71E3] dark:hover:text-[#6EA0F7] cursor-pointer"
          >
            <span>See All Sets</span>
            <span className="rounded-full bg-[var(--surface)] px-1.5 py-0.5 font-mono text-[11px] text-[var(--text-muted)]">
              {sets.length}
            </span>
            <ChevronDown className="h-3.5 w-3.5 opacity-75" />
          </button>
        </div>

        {rightSlot && (
          <div className="flex flex-wrap items-center gap-2.5">{rightSlot}</div>
        )}
      </div>

      {/* Popout Modal: All Standard Sets grouped by Release Year */}
      {modalOpen && (
        <div
          className="fixed inset-0 z-50 flex items-center justify-center bg-black/55 p-4 backdrop-blur-xs"
          onClick={() => setModalOpen(false)}
          role="dialog"
          aria-modal="true"
          aria-label="All Sets"
        >
          <div
            className="flex max-h-[84vh] w-full max-w-3xl flex-col overflow-hidden rounded-2xl border border-[var(--border)] bg-[var(--surface)] shadow-2xl"
            onClick={(e) => e.stopPropagation()}
          >
            {/* Modal header */}
            <div className="flex items-center justify-between border-b border-[var(--border)] px-5 py-4">
              <div>
                <h2 className="text-lg font-bold tracking-tight">Select a Set</h2>
                <p className="text-xs text-[var(--text-muted)]">
                  Choose any set to quiz on ({sets.length} sets)
                </p>
              </div>
              <button
                type="button"
                onClick={() => setModalOpen(false)}
                className="rounded-lg p-1.5 text-[var(--text-muted)] transition-colors hover:bg-[var(--surface-muted)] hover:text-[var(--text)] cursor-pointer"
                aria-label="Close modal"
              >
                <X className="h-5 w-5" />
              </button>
            </div>

            {/* Search bar */}
            <div className="border-b border-[var(--border)] px-5 py-3">
              <div className="relative">
                <Search className="pointer-events-none absolute top-1/2 left-3 h-4 w-4 -translate-y-1/2 text-[var(--text-muted)]" />
                <input
                  type="text"
                  value={search}
                  onChange={(e) => setSearch(e.target.value)}
                  placeholder="Search by set code, name, or year..."
                  className="w-full rounded-xl border border-[var(--border)] bg-[var(--surface-muted)] py-2 pr-3 pl-9 text-sm text-[var(--text)] placeholder:text-[var(--text-muted)] focus:border-[#2F71E3] focus:outline-none"
                  autoFocus
                />
              </div>
            </div>

            {/* Year-sectioned set bubbles */}
            <div className="thin-scroll flex-1 space-y-5 overflow-y-auto px-5 py-4">
              {groupedByYear.length === 0 ? (
                <div className="py-10 text-center text-sm text-[var(--text-muted)]">
                  No sets match &ldquo;{search}&rdquo;.
                </div>
              ) : (
                groupedByYear.map(([year, yearSets]) => (
                  <section key={year}>
                    <div className="mb-2.5 flex items-center gap-2">
                      <h3 className="font-mono text-xs font-bold uppercase tracking-wider text-[#2F71E3] dark:text-[#6EA0F7]">
                        {year}
                      </h3>
                      <div className="h-px flex-1 bg-[var(--border)]" />
                      <span className="text-[11px] text-[var(--text-muted)]">
                        {yearSets.length} {yearSets.length === 1 ? "set" : "sets"}
                      </span>
                    </div>

                    <div className="flex flex-wrap gap-2">
                      {yearSets.map((set) => {
                        const isActive =
                          set.code.toUpperCase() === selectedCode.toUpperCase();
                        return (
                          <button
                            key={set.code}
                            type="button"
                            onClick={() => {
                              onSelectSet(set.code);
                              setModalOpen(false);
                              setSearch("");
                            }}
                            title={`${set.name} (${set.releasedAt})`}
                            className={[
                              "group inline-flex items-center gap-2 rounded-full border px-3.5 py-1.5 text-sm font-semibold transition-all duration-150 cursor-pointer",
                              isActive
                                ? "border-[#2F71E3] bg-[#2F71E3] text-white shadow-sm"
                                : "border-[var(--border)] bg-[var(--surface-muted)]/60 text-[var(--text)] hover:border-[#2F71E3]/70 hover:bg-[var(--surface-muted)]",
                            ].join(" ")}
                          >
                            <img
                              src={set.iconSvgUri}
                              alt={`${set.code} icon`}
                              className={[
                                "h-4 w-4 shrink-0 object-contain transition-transform group-hover:scale-110",
                                isActive ? "brightness-0 invert" : "dark:invert",
                              ].join(" ")}
                              loading="lazy"
                            />
                            <span className="font-mono tracking-wide">{set.code}</span>
                            <span
                              className={[
                                "max-w-[180px] truncate text-xs font-normal",
                                isActive
                                  ? "text-white/85"
                                  : "text-[var(--text-muted)]",
                              ].join(" ")}
                            >
                              {set.name}
                            </span>
                          </button>
                        );
                      })}
                    </div>
                  </section>
                ))
              )}
            </div>
          </div>
        </div>
      )}
    </>
  );
}
