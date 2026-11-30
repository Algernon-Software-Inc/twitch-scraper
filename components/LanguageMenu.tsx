import { useEffect, useRef, useState, type KeyboardEvent } from "react";
import { formatNumber, languageName, serverFiltered } from "@/lib/dashboard";
import type { Source } from "@/lib/types";

const FAVORITES_KEY = "favorite-languages";

type Props = {
  langs: ReadonlySet<string>;
  languages: readonly string[];
  counts: ReadonlyMap<string, number>;
  totals: ReadonlyMap<string, number>;
  source: Source;
  onToggle: (code: string, checked: boolean) => void;
  // A choice the loaded rows do not reflect yet: the field is marked until the page is refreshed.
  pending: boolean;
};

// The language filter: a details menu whose panel floats over the page, so the toolbar never changes height.
export function LanguageMenu({ langs, languages, counts, totals, source, onToggle, pending }: Props) {
  const [open, setOpen] = useState(false);
  const root = useRef<HTMLDetailsElement>(null);
  // Per browser, like the opened-streamers fallback; read after mount so the server and first client render agree.
  const [favorites, setFavorites] = useState<ReadonlySet<string>>(new Set());
  useEffect(() => {
    try {
      const stored: unknown = JSON.parse(localStorage.getItem(FAVORITES_KEY) ?? "[]");
      if (Array.isArray(stored)) setFavorites(new Set(stored.filter((code): code is string => typeof code === "string")));
    } catch {
      // Unreadable storage just means no favorites yet.
    }
  }, []);
  function toggleFavorite(code: string) {
    const next = new Set(favorites);
    if (!next.delete(code)) next.add(code);
    setFavorites(next);
    try {
      localStorage.setItem(FAVORITES_KEY, JSON.stringify([...next]));
    } catch {
      // Storage may be blocked; the star still works for this visit.
    }
  }

  // The menu closes on an outside click and on Escape, like the category list.
  useEffect(() => {
    if (!open) return;
    const close = (event: MouseEvent) => {
      if (!root.current?.contains(event.target as Node)) setOpen(false);
    };
    document.addEventListener("click", close);
    return () => document.removeEventListener("click", close);
  }, [open]);

  function onKeyDown(event: KeyboardEvent) {
    if (event.key === "Escape" && open) {
      setOpen(false);
      root.current?.querySelector("summary")?.focus();
    }
  }

  // Selected languages lead, then favorites, then languages from the last full load by count, then the rest alphabetically.
  // A language with nobody in range stays, dimmed.
  const weight = (code: string) => (langs.has(code) ? (counts.get(code) ?? 0) : (totals.get(code) ?? 0));
  const codes = [...new Set([...languages, ...totals.keys(), ...langs, ...favorites])].sort(
    (a, b) =>
      Number(langs.has(b)) - Number(langs.has(a)) ||
      Number(favorites.has(b)) - Number(favorites.has(a)) ||
      weight(b) - weight(a) ||
      languageName(a).localeCompare(languageName(b)),
  );
  const picked = [...langs].map(languageName);
  const summary = picked.length === 0 ? "Any" : picked.length <= 2 ? picked.join(", ") : `${picked.length} languages`;

  return (
    <div className="field f-langs" data-pending={pending ? "" : undefined}>
      <span className="label" aria-hidden="true">
        Language
      </span>
      <details id="langs" ref={root} open={open} onKeyDown={onKeyDown}>
        {/* React owns `open`: the native toggle event arrives a task late, so an Escape right after a click could be missed. */}
        <summary
          className="input"
          onClick={(event) => {
            event.preventDefault();
            setOpen(!open);
          }}
        >
          <span className="visually-hidden">Language: </span>
          <span id="langs-summary">{summary}</span>
        </summary>
        <div className="langs__panel">
          <div className="chips" id="chips">
            {codes.map((code) => {
              const id = `lang-${code}`;
              const checked = langs.has(code);
              const n = serverFiltered(source) && !checked ? (totals.get(code) ?? 0) : (counts.get(code) ?? 0);
              return (
                <span className="chip" key={code} data-empty={n === 0 && !checked ? "" : undefined}>
                  <input type="checkbox" id={id} value={code} checked={checked} onChange={(event) => onToggle(code, event.currentTarget.checked)} />
                  <label htmlFor={id}>
                    {languageName(code)} <span className="num">{formatNumber(n)}</span>
                  </label>
                  <button
                    type="button"
                    className="chip__star"
                    aria-pressed={favorites.has(code)}
                    aria-label={`${favorites.has(code) ? "Remove" : "Add"} ${languageName(code)} ${favorites.has(code) ? "from" : "to"} favorites`}
                    title={favorites.has(code) ? "Remove from favorites" : "Add to favorites"}
                    onClick={() => toggleFavorite(code)}
                  >
                    <svg viewBox="0 0 24 24" width="14" height="14" aria-hidden="true">
                      <path
                        d="M12 2.5l2.94 6.1 6.56.9-4.8 4.6 1.2 6.6L12 17.5l-5.9 3.2 1.2-6.6-4.8-4.6 6.56-.9z"
                        fill={favorites.has(code) ? "currentColor" : "none"}
                        stroke="currentColor"
                        strokeWidth="1.8"
                        strokeLinejoin="round"
                      />
                    </svg>
                  </button>
                </span>
              );
            })}
          </div>
          <p className="help" id="langs-help">
            {codes.length ? "None selected shows every language." : "Languages appear once a category is loaded."}
          </p>
        </div>
      </details>
    </div>
  );
}
