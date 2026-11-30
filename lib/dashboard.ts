// Pure dashboard logic. No DOM access, so `bun test` can import it.
import { matchesSponsorFilter, SPONSOR_CATEGORIES } from "./sponsors";
import type { Category, Contact, ContactKind, Source, SponsorCategory, Stream } from "./types";

// How far back "streamed recently" reaches, in days.
export const OFFLINE_DAYS = [1, 3, 5, 7] as const;
export type OfflineDays = (typeof OFFLINE_DAYS)[number];

// Not a Twitch category: id "0" asks for live streams from every category (the most-watched ones only).
export const ANY_CATEGORY: Category = { id: "0", name: "Any category" };
export const ANY_CATEGORY_PAGES = 10;

// Offline channels are read from the most-watched recent broadcasts of today's top categories: this many pages each.
export const ANY_CATEGORY_OFFLINE_PAGES = 2;

export const CONTACT_LABEL: Record<ContactKind, string> = {
  email: "Email",
  telegram: "TG",
  discord: "Discord",
  vk: "VK",
  youtube: "YT",
  boosty: "Boosty",
  donationalerts: "Donate",
  memealerts: "Memes",
  instagram: "IG",
  tiktok: "TikTok",
  kick: "Kick",
  vkplay: "VK Play",
  steam: "Steam",
  website: "Web",
};

export type StatusToken = "live" | "offline";

// Offline channels are only listed when asked for: nothing chosen means both kinds, so only "live" alone skips them.
export const wantsOffline = (status: ReadonlySet<StatusToken>) => status.size === 0 || status.has("offline");

// What the Contacts column shows: the parsed contacts, or the bare Telegram link older rows carry.
export function streamContacts(stream: Stream): Contact[] {
  if (stream.contacts?.length) return stream.contacts;
  return stream.telegram ? [{ kind: "telegram", value: stream.telegram, label: null }] : [];
}

// Tokens: "any" (has a contact), "none" (has no contact), "kind:telegram"; a streamer matches if one applies.
export function matchesContactFilter(stream: Stream, filter: ReadonlySet<string>): boolean {
  if (!filter.size) return true;
  const contacts = streamContacts(stream);
  for (const token of filter) {
    if (token === "any" ? contacts.length > 0 : token === "none" ? contacts.length === 0 : contacts.some((c) => `kind:${c.kind}` === token)) return true;
  }
  return false;
}

export type SortKey = "viewers" | "followers" | "live" | "status" | "name" | "language" | "contacts" | "sponsors" | "title";
export type SortDir = "asc" | "desc";
export type SortSpec = { key: SortKey; dir: SortDir };

export const DEFAULT_DIR: Record<SortKey, SortDir> = { viewers: "desc", followers: "desc", live: "desc", status: "desc", name: "asc", language: "asc", contacts: "desc", sponsors: "desc", title: "asc" };

// Languages Twitch lets a broadcaster pick, for the language menu before any streamers have been loaded.
export const TWITCH_LANGUAGES = ["en", "id", "ca", "da", "de", "es", "fr", "it", "hu", "nl", "no", "pl", "pt", "ro", "sk", "fi", "sv", "tl", "vi", "tr", "cs", "el", "bg", "ru", "uk", "ar", "ms", "hi", "th", "zh", "ja", "ko", "asl", "other"];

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
  minFollowers: number | null;
  maxFollowers: number | null;
  hideOpened: boolean;
  includeOffline: boolean;
  offlineDays: OfflineDays;
  langs: ReadonlySet<string>;
  // Any of "any" | "category:casino" | "brand:winline"; a streamer matches if one applies.
  sponsors: ReadonlySet<string>;
  // Empty shows every loaded streamer; otherwise only the chosen kinds. Choosing "offline" also loads recent broadcasters.
  status: ReadonlySet<StatusToken>;
  // Any of "any" | "none" | "kind:telegram"; a streamer matches if one applies.
  contacts: ReadonlySet<string>;
  sorts: SortSpec[];
};

export const DEFAULT_FILTERS: Filters = { game: null, min: null, max: null, minFollowers: null, maxFollowers: null, hideOpened: false, includeOffline: true, offlineDays: 7, langs: new Set(), sponsors: new Set(), status: new Set(), contacts: new Set(), sorts: [{ key: "viewers", dir: "desc" }] };

// `totals` counts every loaded streamer per language, so chips keep one order whatever the filters say.
// `counts` is per language after the viewer and follower ranges but before the language choice,
// so a chip shows how many streamers it would add.
export function applyFilters(
  all: readonly Stream[],
  { min, max, minFollowers, maxFollowers, langs, sponsors, status = new Set<StatusToken>(), contacts = new Set<string>() }: Pick<Filters, "min" | "max" | "minFollowers" | "maxFollowers" | "langs" | "sponsors"> & Partial<Pick<Filters, "status" | "contacts">>,
  hidden?: ReadonlySet<string>,
) {
  // A streamer whose follower count is unknown cannot satisfy a follower bound.
  const followersOk = (s: Stream) =>
    (minFollowers == null && maxFollowers == null) ||
    (s.followers != null && (minFollowers == null || s.followers >= minFollowers) && (maxFollowers == null || s.followers <= maxFollowers));
  const inView = all.filter(
    (s) =>
      (min == null || s.viewers >= min) &&
      (max == null || s.viewers <= max) &&
      followersOk(s) &&
      matchesSponsorFilter(s.sponsors ?? [], sponsors) &&
      (status.size === 0 || status.has(s.live === false ? "offline" : "live")) &&
      matchesContactFilter(s, contacts) &&
      !hidden?.has(s.id),
  );
  return {
    shown: langs.size ? inView.filter((s) => langs.has(s.language || "unknown")) : inView,
    counts: tally(inView),
    totals: tally(all),
  };
}

const compare: Record<SortKey, (a: Stream, b: Stream) => number> = {
  viewers: (a, b) => a.viewers - b.viewers,
  followers: (a, b) => (a.followers ?? -1) - (b.followers ?? -1),
  name: (a, b) => a.name.localeCompare(b.name, undefined, { sensitivity: "base" }),
  language: (a, b) => languageName(a.language).localeCompare(languageName(b.language)),
  // An earlier start means a longer stream, so ascending is shortest first.
  live: (a, b) => {
    const x = a.startedAt ?? "";
    const y = b.startedAt ?? "";
    return Number(x < y) - Number(x > y);
  },
  // Live channels first when descending, offline first when ascending; later sorts order within each group.
  status: (a, b) => Number(a.live !== false) - Number(b.live !== false),
  contacts: (a, b) => (a.contacts?.length ?? 0) - (b.contacts?.length ?? 0),
  // Descending puts streamers with a sponsor first, ascending those with none.
  sponsors: (a, b) => Number((a.sponsors?.length ?? 0) > 0) - Number((b.sponsors?.length ?? 0) > 0),
  title: (a, b) => a.title.localeCompare(b.title, undefined, { sensitivity: "base" }),
};

// Earlier sorts win; a later one only orders rows the earlier ones tie on.
export function sortStreams(list: Stream[], sorts: readonly SortSpec[]): Stream[] {
  return list.sort((a, b) => {
    for (const { key, dir } of sorts) {
      const result = compare[key](a, b);
      if (result) return dir === "asc" ? result : -result;
    }
    return 0;
  });
}

// Under a day: "3 h 5 min"; from a day on the minutes drop out: "2 d 5 h".
export function formatDuration(ms: number): string {
  if (!Number.isFinite(ms)) return "—";
  const minutes = Math.max(0, Math.floor(ms / 60000));
  const hours = Math.floor(minutes / 60);
  if (hours >= 24) return `${Math.floor(hours / 24)}\u00a0d ${hours % 24}\u00a0h`;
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
  const dirParam = q.get("dir");
  // `sort=name:asc,viewers:desc`; a bare key takes its default direction (or the legacy `dir` for the first one).
  const parsed = (q.get("sort") ?? "").split(",").flatMap((part, i): SortSpec[] => {
    const [key = "", given] = part.split(":");
    if (!Object.hasOwn(DEFAULT_DIR, key)) return [];
    const legacy = i === 0 && (dirParam === "asc" || dirParam === "desc") ? dirParam : undefined;
    const dir = given === "asc" || given === "desc" ? given : (legacy ?? DEFAULT_DIR[key as SortKey]);
    return [{ key: key as SortKey, dir }];
  });
  const sorts = parsed.filter((s, i) => parsed.findIndex((o) => o.key === s.key) === i);
  const sponsors = new Set(
    (q.get("sponsor") ?? "")
      .split(",")
      .filter(
        (token) =>
          token === "any" ||
          (token.startsWith("category:") && SPONSOR_CATEGORIES.includes(token.slice("category:".length) as SponsorCategory)) ||
          /^brand:[a-z0-9.-]{1,60}$/.test(token),
      ),
  );
  const contacts = new Set(
    (q.get("contacts") ?? "")
      .split(",")
      .filter((token) => token === "any" || token === "none" || (token.startsWith("kind:") && Object.hasOwn(CONTACT_LABEL, token.slice("kind:".length)))),
  );
  const status = new Set((q.get("status") ?? "").split(",").filter((token): token is StatusToken => token === "live" || token === "offline"));
  return {
    game: /^\d+$/.test(game) ? { id: game, name: q.get("name") || game } : null,
    min: bound("min"),
    max: bound("max"),
    minFollowers: bound("fmin"),
    maxFollowers: bound("fmax"),
    hideOpened: q.get("hide") === "1",
    includeOffline: wantsOffline(status),
    offlineDays: OFFLINE_DAYS.find((days) => String(days) === q.get("days")) ?? 7,
    langs: new Set((q.get("lang") ?? "").split(",").filter(Boolean)),
    sponsors,
    status,
    contacts,
    sorts: sorts.length ? sorts : DEFAULT_FILTERS.sorts,
  };
}

// An empty string means "no query", which `history.replaceState` cannot express: callers fall back to the pathname.
export function filtersToSearch({ game, min, max, minFollowers, maxFollowers, hideOpened, offlineDays, langs, sponsors, status, contacts, sorts }: Filters): string {
  const q = new URLSearchParams();
  if (game) {
    q.set("game", game.id);
    q.set("name", game.name);
  }
  if (min !== null) q.set("min", String(min));
  if (max !== null) q.set("max", String(max));
  if (minFollowers !== null) q.set("fmin", String(minFollowers));
  if (maxFollowers !== null) q.set("fmax", String(maxFollowers));
  if (hideOpened) q.set("hide", "1");
  if (offlineDays !== 7) q.set("days", String(offlineDays));
  if (langs.size) q.set("lang", [...langs].join(","));
  if (sponsors.size) q.set("sponsor", [...sponsors].join(","));
  if (status.size) q.set("status", [...status].join(","));
  if (contacts.size) q.set("contacts", [...contacts].join(","));
  const sortParam = sorts.map(({ key, dir }) => `${key}:${dir}`).join(",");
  if (sortParam !== DEFAULT_FILTERS.sorts.map(({ key, dir }) => `${key}:${dir}`).join(",")) q.set("sort", sortParam);
  const search = q.toString();
  return search && `?${search}`;
}
