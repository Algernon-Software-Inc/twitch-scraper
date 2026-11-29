// Pure dashboard logic. No DOM access, so `bun test` can import it.

const names = new Intl.DisplayNames(["en"], { type: "language" });
const OVERRIDES = { other: "Other", asl: "American Sign Language", unknown: "Unknown" };

export function languageName(code) {
  if (!code) return "Unknown";
  if (OVERRIDES[code]) return OVERRIDES[code];
  try {
    return names.of(code) ?? code;
  } catch {
    return code;
  }
}

// Viewers come and go while we page, so a streamer can appear on two pages: keep one row, the latest.
export function addStreams(map, streams) {
  for (const stream of streams) map.set(stream.id, stream);
}

function tally(streams) {
  const counts = new Map();
  for (const s of streams) {
    const key = s.language || "unknown";
    counts.set(key, (counts.get(key) ?? 0) + 1);
  }
  return counts;
}

// `totals` counts every loaded streamer per language, so chips keep one order whatever the filters say.
// `counts` is per language after the viewer range but before the language choice,
// so a chip shows how many streamers it would add.
export function applyFilters(all, { min, max, langs }) {
  const inView = all.filter((s) => (min == null || s.viewers >= min) && (max == null || s.viewers <= max));
  return {
    shown: langs.size ? inView.filter((s) => langs.has(s.language || "unknown")) : inView,
    counts: tally(inView),
    totals: tally(all),
  };
}

const compare = {
  viewers: (a, b) => a.viewers - b.viewers,
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  language: (a, b) => languageName(a.language).localeCompare(languageName(b.language)),
  // An earlier start means a longer stream, so ascending is shortest first.
  live: (a, b) => (a.startedAt < b.startedAt) - (a.startedAt > b.startedAt),
};

export function sortStreams(list, key, dir) {
  const sign = dir === "asc" ? 1 : -1;
  return list.sort((a, b) => sign * compare[key](a, b));
}

export function formatDuration(ms) {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  return hours ? `${hours}\u00a0h ${minutes % 60}\u00a0min` : `${minutes}\u00a0min`;
}
