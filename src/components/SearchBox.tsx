import React, { useEffect, useRef, useState } from "react";
import { Compass, Loader2, MapPin, Search, X } from "lucide-react";
import type { Coordinates, LocaleCode, SearchSuggestion } from "../types";
import type { Translations } from "../i18n";
import { searchPlaces } from "../utils/geocoder";
import { distanceMeters } from "../utils/geo";

interface SearchBoxProps {
  currentLocation: Coordinates;
  locale: LocaleCode;
  t: Translations;
  onSelect: (item: SearchSuggestion) => void;
}

export const SearchBox: React.FC<SearchBoxProps> = ({
  currentLocation,
  locale,
  t,
  onSelect,
}) => {
  const [query, setQuery] = useState("");
  const [results, setResults] = useState<SearchSuggestion[]>([]);
  const [loading, setLoading] = useState(false);
  const [open, setOpen] = useState(false);
  const [hasSearched, setHasSearched] = useState(false);
  const [activeIndex, setActiveIndex] = useState(0);

  const wrapperRef = useRef<HTMLDivElement | null>(null);
  const inputRef = useRef<HTMLInputElement | null>(null);
  const abortRef = useRef<AbortController | null>(null);
  // Garante que a busca automática só rode quando o usuário está digitando, nunca após selecionar um item
  const isUserTypingRef = useRef(false);

  // Fecha o dropdown ao clicar fora
  useEffect(() => {
    const onDocPointerDown = (e: PointerEvent) => {
      if (wrapperRef.current && !wrapperRef.current.contains(e.target as Node)) {
        setOpen(false);
      }
    };
    document.addEventListener("pointerdown", onDocPointerDown);
    return () => document.removeEventListener("pointerdown", onDocPointerDown);
  }, []);

  // Busca com debounce somente durante digitação ativa
  useEffect(() => {
    if (!isUserTypingRef.current) {
      return;
    }

    const trimmed = query.trim();
    if (!trimmed) {
      abortRef.current?.abort();
      setResults([]);
      setLoading(false);
      setHasSearched(false);
      setOpen(false);
      return;
    }

    const timer = window.setTimeout(async () => {
      if (!isUserTypingRef.current) return;
      abortRef.current?.abort();
      const controller = new AbortController();
      abortRef.current = controller;
      setLoading(true);

      try {
        const items = await searchPlaces(
          trimmed,
          currentLocation,
          locale,
          t.searchDirectCoords,
          controller.signal
        );
        if (!isUserTypingRef.current) return;
        setResults(items);
        setActiveIndex(0);
        setHasSearched(true);
        setOpen(true);
      } catch (err) {
        if ((err as Error)?.name !== "AbortError" && isUserTypingRef.current) {
          setResults([]);
          setHasSearched(true);
        }
      } finally {
        if (!controller.signal.aborted) {
          setLoading(false);
        }
      }
    }, 260);

    return () => window.clearTimeout(timer);
    // eslint-disable-next-line react-hooks/exhaustive-deps
  }, [query, locale]);

  const commitSelection = (item: SearchSuggestion) => {
    // Cancela qualquer requisição pendente e limpa todas as demais sugestões da lista
    isUserTypingRef.current = false;
    abortRef.current?.abort();
    setLoading(false);
    setResults([]);
    setHasSearched(false);
    setOpen(false);
    setQuery(item.title);
    inputRef.current?.blur();
    onSelect(item);
  };

  const handleSubmit = async (e: React.FormEvent) => {
    e.preventDefault();
    const trimmed = query.trim();
    if (!trimmed) return;

    if (results.length > 0) {
      commitSelection(results[Math.min(activeIndex, results.length - 1)]);
      return;
    }

    abortRef.current?.abort();
    const controller = new AbortController();
    abortRef.current = controller;
    setLoading(true);
    try {
      const items = await searchPlaces(
        trimmed,
        currentLocation,
        locale,
        t.searchDirectCoords,
        controller.signal
      );
      if (items.length > 0) {
        commitSelection(items[0]);
      } else {
        setResults([]);
        setHasSearched(true);
        setOpen(true);
      }
    } finally {
      setLoading(false);
    }
  };

  const handleKeyDown = (e: React.KeyboardEvent<HTMLInputElement>) => {
    if (!open || results.length === 0) {
      if (e.key === "Escape") setOpen(false);
      return;
    }
    if (e.key === "ArrowDown") {
      e.preventDefault();
      setActiveIndex((prev) => (prev + 1) % results.length);
    } else if (e.key === "ArrowUp") {
      e.preventDefault();
      setActiveIndex((prev) => (prev - 1 + results.length) % results.length);
    } else if (e.key === "Escape") {
      e.preventDefault();
      setOpen(false);
    }
  };

  const formatDist = (target: Coordinates): string => {
    const m = distanceMeters(currentLocation, target);
    if (m < 1000) return `${Math.round(m)} m`;
    const km = m / 1000;
    return km >= 100 ? `${Math.round(km)} km` : `${km.toFixed(1)} km`;
  };

  return (
    <div ref={wrapperRef} className="relative w-full max-w-md">
      <form
        onSubmit={handleSubmit}
        className="flex h-9 items-center gap-2 rounded-lg border border-zinc-300/90 bg-white/95 px-3 shadow-sm backdrop-blur-md transition focus-within:border-blue-600 focus-within:ring-2 focus-within:ring-blue-600/15 dark:border-zinc-700/90 dark:bg-zinc-900/95 dark:focus-within:border-blue-500"
      >
        {loading ? (
          <Loader2 className="h-4 w-4 shrink-0 animate-spin text-zinc-400" />
        ) : (
          <Search className="h-4 w-4 shrink-0 text-zinc-400" />
        )}

        <input
          ref={inputRef}
          type="text"
          value={query}
          onFocus={() => {
            if (results.length > 0) setOpen(true);
          }}
          onChange={(e) => {
            isUserTypingRef.current = true;
            setQuery(e.target.value);
          }}
          onKeyDown={handleKeyDown}
          placeholder={t.searchPlaceholder}
          aria-label={t.searchPlaceholder}
          className="w-full min-w-0 bg-transparent text-[13px] text-zinc-900 placeholder-zinc-400 focus:outline-none dark:text-zinc-100 dark:placeholder-zinc-500"
        />

        {query && (
          <button
            type="button"
            onClick={() => {
              isUserTypingRef.current = false;
              abortRef.current?.abort();
              setQuery("");
              setResults([]);
              setHasSearched(false);
              setOpen(false);
              inputRef.current?.focus();
            }}
            title={t.searchClear}
            aria-label={t.searchClear}
            className="rounded p-0.5 text-zinc-400 transition hover:bg-zinc-100 hover:text-zinc-600 dark:hover:bg-zinc-800 dark:hover:text-zinc-200"
          >
            <X className="h-3.5 w-3.5" />
          </button>
        )}
      </form>

      {open && (results.length > 0 || (hasSearched && !loading && query.trim().length >= 2)) && (
        <div
          role="listbox"
          className="absolute top-11 right-0 left-0 z-50 overflow-hidden rounded-xl border border-zinc-200 bg-white shadow-xl dark:border-zinc-700/90 dark:bg-zinc-900"
        >
          {results.length === 0 ? (
            <div className="px-3.5 py-3 text-xs text-zinc-500 dark:text-zinc-400">
              {t.searchNoResults}
            </div>
          ) : (
            <ul className="max-h-72 divide-y divide-zinc-100 overflow-y-auto dark:divide-zinc-800/80">
              {results.map((item, idx) => {
                const active = idx === activeIndex;
                return (
                  <li key={item.id}>
                    <button
                      type="button"
                      onMouseEnter={() => setActiveIndex(idx)}
                      onClick={() => commitSelection(item)}
                      className={`flex w-full items-start justify-between gap-3 px-3.5 py-2.5 text-left transition ${
                        active
                          ? "bg-blue-50/90 dark:bg-blue-950/40"
                          : "hover:bg-zinc-50 dark:hover:bg-zinc-800/60"
                      }`}
                    >
                      <div className="flex min-w-0 items-start gap-2.5">
                        {item.isCoordinate ? (
                          <Compass className="mt-0.5 h-4 w-4 shrink-0 text-blue-600 dark:text-blue-400" />
                        ) : (
                          <MapPin className="mt-0.5 h-4 w-4 shrink-0 text-zinc-400 dark:text-zinc-500" />
                        )}
                        <div className="min-w-0">
                          <div className="truncate text-[13px] font-medium text-zinc-900 dark:text-zinc-100">
                            {item.title}
                          </div>
                          {item.subtitle && (
                            <div className="truncate text-[11px] text-zinc-500 dark:text-zinc-400">
                              {item.subtitle}
                            </div>
                          )}
                        </div>
                      </div>
                      <span className="shrink-0 pt-0.5 text-[11px] tabular-nums text-zinc-400 dark:text-zinc-500">
                        {formatDist(item.coords)}
                      </span>
                    </button>
                  </li>
                );
              })}
            </ul>
          )}
        </div>
      )}
    </div>
  );
};
