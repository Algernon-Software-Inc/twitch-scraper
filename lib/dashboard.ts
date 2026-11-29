// Pure dashboard logic. No DOM access, so `bun test` can import it.
import type { Category, Source, Stream } from "./types";

export type SortKey = "viewers" | "live" | "name" | "language";
export type SortDir = "asc" | "desc";

export const DEFAULT_DIR: Record<SortKey, SortDir> = { viewers: "desc", live: "desc", name: "asc", language: "asc" };

// Language pages the sidecar can select, assumed until /api/languages answers.
export const SIDECAR_LANGUAGES = 34;

const names = new Intl.DisplayNames(["en"], { type: "language" });
const OVERRIDES: Record<string, string> = { other: "Other", asl: "American Sign Language", unknown: "Unknown" };

export const formatNumber = new Intl.NumberFormat().format;

export function languageName(code: string | null | undefined): string {
  if (!code) return "Unknown";
  if (OVERRIDES[code]) return OVERRIDES[code];
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

// The sidecar sources can only return a first page, so they filter on the server.
export function serverFiltered(source: Source): boolean {
  return source === "selenium" || source === "graphql";
}

// Viewers come and go while we page, so a streamer can appear on two pages: keep one row, the latest.
export function addStreams(map: Map<string, Stream>, streams: Iterable<Stream>) {
  for (const stream of streams) map.set(stream.id, stream);
}

export function tally(streams: Iterable<Stream>): Map<string, number> {
  const counts = new Map<string, number>();
  for (const s of streams) {
    const key = s.language || "unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

export type Filters = {
  game: Category | null;
  min: number | null;
  max: number | null;
  langs: ReadonlySet<string>;
  sort: SortKey;
  dir: SortDir;
};

export const DEFAULT_FILTERS: Filters = { game: null, min: null, max: null, langs: new Set(), sort: "viewers", dir: "desc" };

// `totals` counts every loaded streamer per language, so chips keep one order whatever the filters say.
// `counts` is per language after the viewer range but before the language choice,
// so a chip shows how many streamers it would add.
export function applyFilters(all: readonly Stream[], { min, max, langs }: Pick<Filters, "min" | "max" | "langs">) {
  const inView = all.filter((s) => (min == null || s.viewers >= min) && (max == null || s.viewers <= max));
  return {
    shown: langs.size ? inView.filter((s) => langs.has(s.language || "unknown")) : inView,
    counts: tally(inView),
    totals: tally(all),
  };
}

const compare: Record<SortKey, (a: Stream, b: Stream) => number> = {
  viewers: (a, b) => a.viewers - b.viewers,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  language: (a, b) => languageName(a.language).localeCompare(languageName(b.language)),
  // An earlier start means a longer stream, so ascending is shortest first.
  live: (a, b) => {
    const x = a.startedAt ?? "";
    const y = b.startedAt ?? "";
    return Number(x < y) - Number(x > y);
  },
};

export function sortStreams(list: Stream[], key: SortKey, dir: SortDir): Stream[] {
  const sign = dir === "asc" ? 1 : -1;
  return list.sort((a, b) => sign * compare[key](a, b));
}

export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}\u00a0h ${minutes % 60}\u00a0min` : `${minutes}\u00a0min`;
}

// ---- State in the URL, so a filtered view can be bookmarked or shared ----

export function parseFilters(search: string): Filters {
  const q = new URLSearchParams(search);
  const bound = (key: string) => {
    const n = Number(q.get(key));
    return q.get(key) && Number.isInteger(n) && n >= 0 ? n : null;
  };
  const game = q.get("game") ?? "";
  const sortParam = q.get("sort") ?? "";
  const sort = Object.hasOwn(DEFAULT_DIR, sortParam) ? (sortParam as SortKey) : DEFAULT_FILTERS.sort;
  const dirParam = q.get("dir");
  return {
    game: /^\d+$/.test(game) ? { id: game, name: q.get("name") || game } : null,
    min: bound("min"),
    max: bound("max"),
    langs: new Set((q.get("lang") ?? "").split(",").filter(Boolean)),
    sort,
    dir: dirParam === "asc" || dirParam === "desc" ? dirParam : DEFAULT_DIR[sort],
  };
}

// An empty string means "no query", which `history.replaceState` cannot express: callers fall back to the pathname.
export function filtersToSearch({ game, min, max, langs, sort, dir }: Filters): string {
  const q = new URLSearchParams();
  if (game) {
    q.set("game", game.id);
    q.set("name", game.name);
  }
  if (min !== null) q.set("min", String(min));
  if (max !== null) q.set("max", String(max));
  if (langs.size) q.set("lang", [...langs].join(","));
  if (sort !== DEFAULT_FILTERS.sort || dir !== DEFAULT_FILTERS.dir) {
    q.set("sort", sort);
    q.set("dir", dir);
  }
  const search = q.toString();
  return search && `?${search}`;
}
