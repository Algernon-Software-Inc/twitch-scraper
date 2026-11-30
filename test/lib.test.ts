import { expect, test } from "bun:test";
import { addStreams, applyFilters, formatDuration, languageName, sortStreams } from "../lib/dashboard";
import type { SponsorCategory } from "../lib/types";

const stream = (id: string, viewers: number, language = "en", startedAt = "2026-01-01T10:00:00Z") => ({
  id,
  name: id,
  login: id,
  viewers,
  language,
  title: "",
  startedAt,
});

test("a streamer seen on two pages is kept once, with the latest count", () => {
  const map = new Map();
  addStreams(map, [stream("a", 100), stream("b", 90)]);
  addStreams(map, [stream("b", 95), stream("c", 10)]);
  expect([...map.values()].map((s) => [s.id, s.viewers])).toEqual([["a", 100], ["b", 95], ["c", 10]]);
});

test("viewer range applies first; language counts ignore the language choice and totals ignore the range", () => {
  const all = [stream("a", 500, "en"), stream("b", 120, "es"), stream("c", 80, "es"), stream("d", 10, "en")];
  const { shown, counts, totals } = applyFilters(all, { min: 50, max: 400, minFollowers: null, maxFollowers: null, langs: new Set(["es"]), sponsors: new Set() });
  expect(shown.map((s) => s.id)).toEqual(["b", "c"]);
  expect(Object.fromEntries(counts)).toEqual({ es: 2 });
  expect(Object.fromEntries(totals)).toEqual({ en: 2, es: 2 });
});

test("descending 'live for' puts the earliest start first", () => {
  const list = [stream("new", 1, "en", "2026-01-01T12:00:00Z"), stream("old", 1, "en", "2026-01-01T08:00:00Z")];
  expect(sortStreams(list, [{ key: "live", dir: "desc" }]).map((s) => s.id)).toEqual(["old", "new"]);
});

test("a later sort only orders rows the earlier one ties on", () => {
  const list = [{ ...stream("a", 5), name: "b" }, { ...stream("b", 9), name: "z" }, { ...stream("c", 5), name: "a" }];
  const sorted = sortStreams(list, [{ key: "viewers", dir: "desc" }, { key: "name", dir: "asc" }]);
  expect(sorted.map((s) => s.id)).toEqual(["b", "c", "a"]);
});

test("the sponsors sort splits streamers with a sponsor from those with none", () => {
  const sponsor = { name: "X", category: "casino" } as never;
  const list = [{ ...stream("none", 1), sponsors: [], contacts: [] }, { ...stream("has", 1), sponsors: [sponsor], contacts: [] }];
  expect(sortStreams([...list], [{ key: "sponsors", dir: "desc" }]).map((s) => s.id)).toEqual(["has", "none"]);
  expect(sortStreams([...list], [{ key: "sponsors", dir: "asc" }]).map((s) => s.id)).toEqual(["none", "has"]);
});

test("missing language and start time render explicitly instead of NaN or null", () => {
  expect(languageName(null)).toBe("Unknown");
  expect(formatDuration(Number.NaN)).toBe("—");
});

test("durations switch from hours to days after 24 hours", () => {
  const min = 60_000;
  expect(formatDuration(45 * min)).toBe("45\u00a0min");
  expect(formatDuration(23 * 60 * min + 59 * min)).toBe("23\u00a0h 59\u00a0min");
  expect(formatDuration(25 * 60 * min + 30 * min)).toBe("1\u00a0d 1\u00a0h");
  expect(formatDuration(75 * 60 * min)).toBe("3\u00a0d 3\u00a0h");
});

test("streams without a language group under unknown", () => {
  const all = [{ ...stream("a", 10), language: null }];
  const { shown, counts } = applyFilters(all, { min: null, max: null, minFollowers: null, maxFollowers: null, langs: new Set(["unknown"]), sponsors: new Set() });
  expect(shown.map((s) => s.id)).toEqual(["a"]);
  expect(Object.fromEntries(counts)).toEqual({ unknown: 1 });
});

test("sponsor filter matches a category, a brand, or any sponsor", () => {
  const all = [
    { ...stream("a", 10), sponsors: [{ id: "winline", name: "Winline", categories: ["betting"] as SponsorCategory[] }] },
    { ...stream("b", 10), sponsors: [{ id: "csgoroll", name: "CSGORoll", categories: ["cases", "roulette", "upgrader"] as SponsorCategory[] }] },
    stream("c", 10),
  ];
  const run = (...tokens: string[]) =>
    applyFilters(all, { min: null, max: null, minFollowers: null, maxFollowers: null, langs: new Set(), sponsors: new Set(tokens) }).shown.map((s) => s.id);
  expect(run()).toEqual(["a", "b", "c"]);
  expect(run("any")).toEqual(["a", "b"]);
  expect(run("category:roulette")).toEqual(["b"]);
  expect(run("brand:winline")).toEqual(["a"]);
  expect(run("brand:winline", "category:roulette")).toEqual(["a", "b"]);
});

test("follower bounds drop streamers outside them and those with an unknown count", () => {
  const all = [{ ...stream("a", 10), followers: 500 }, { ...stream("b", 10), followers: 5000 }, stream("c", 10)];
  const run = (minFollowers: number | null, maxFollowers: number | null) =>
    applyFilters(all, { min: null, max: null, minFollowers, maxFollowers, langs: new Set(), sponsors: new Set() }).shown.map((s) => s.id);
  expect(run(1000, null)).toEqual(["b"]);
  expect(run(null, 1000)).toEqual(["a"]);
  expect(run(null, null)).toEqual(["a", "b", "c"]);
});

test("status and contacts filters narrow the rows", () => {
  const none = { ...stream("none", 1), live: true, sponsors: [], contacts: [] };
  const tg = { ...stream("tg", 1), live: false, sponsors: [], contacts: [{ kind: "telegram" as const, value: "https://t.me/x", label: null }] };
  const base = { min: null, max: null, minFollowers: null, maxFollowers: null, langs: new Set<string>(), sponsors: new Set<string>() };
  const ids = (extra: object) => applyFilters([none, tg] as never, { ...base, ...extra }).shown.map((s) => s.id);
  expect(ids({ status: new Set(["live"]) })).toEqual(["none"]);
  expect(ids({ status: new Set(["offline"]) })).toEqual(["tg"]);
  expect(ids({ status: new Set(["live", "offline"]) })).toEqual(["none", "tg"]);
  expect(ids({ contacts: new Set(["any"]) })).toEqual(["tg"]);
  expect(ids({ contacts: new Set(["none"]) })).toEqual(["none"]);
  expect(ids({ contacts: new Set(["kind:telegram", "none"]) })).toEqual(["none", "tg"]);
  expect(ids({ status: new Set(["live"]), contacts: new Set(["any"]) })).toEqual([]);
});
