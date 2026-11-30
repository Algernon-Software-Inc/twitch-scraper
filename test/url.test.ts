import { expect, test } from "bun:test";
import { DEFAULT_FILTERS, filtersToSearch, parseFilters, type Filters } from "../lib/dashboard";

test("a shared link restores the filters it was written from", () => {
  const filters: Filters = {
    game: { id: "509658", name: "Just Chatting & Co" },
    min: 10,
    max: 500,
    minFollowers: 1000,
    maxFollowers: 250000,
    hideOpened: true,
    includeOffline: true,
    offlineDays: 5,
    langs: new Set(["en", "pt"]),
    sponsors: new Set(["category:casino", "brand:winline"]),
    status: new Set(["offline"]),
    contacts: new Set(["any", "kind:telegram"]),
    sorts: [{ key: "name", dir: "desc" }, { key: "viewers", dir: "desc" }],
  };
  expect(parseFilters(filtersToSearch(filters))).toEqual(filters);
});

test("untouched filters leave the address bar bare", () => {
  expect(filtersToSearch(DEFAULT_FILTERS)).toBe("");
});

test("status and contacts filters survive the link, and unknown values are dropped", () => {
  expect(parseFilters("?status=live&contacts=none,kind:email").status).toEqual(new Set(["live"]));
  expect(parseFilters("?status=live&contacts=none,kind:email").contacts).toEqual(new Set(["none", "kind:email"]));
  expect(parseFilters("?status=weird&contacts=kind:nope,x").status.size).toBe(0);
  expect(parseFilters("?status=weird&contacts=kind:nope,x").contacts.size).toBe(0);
  expect(parseFilters("?status=offline").includeOffline).toBe(true);
  expect(parseFilters("?status=live").includeOffline).toBe(false);
  expect(parseFilters("?game=1").includeOffline).toBe(true);
});

test("garbage in the address bar falls back to the defaults", () => {
  expect(parseFilters("?game=abc&min=-5&max=x&sort=zzz&dir=up&lang=&sponsor=category:nope")).toEqual(DEFAULT_FILTERS);
});

test("a sort column brings its own direction unless the link says otherwise", () => {
  expect(parseFilters("?sort=name").sorts).toEqual([{ key: "name", dir: "asc" }]);
  expect(parseFilters("?sort=name&dir=desc").sorts).toEqual([{ key: "name", dir: "desc" }]);
  expect(parseFilters("?sort=live:asc,name,live").sorts).toEqual([{ key: "live", dir: "asc" }, { key: "name", dir: "asc" }]);
  expect(parseFilters("?game=33214").game).toEqual({ id: "33214", name: "33214" });
});

test("the offline look-back defaults to 7 days and only a different choice reaches the link", () => {
  expect(parseFilters("?game=1").offlineDays).toBe(7);
  expect(filtersToSearch({ ...DEFAULT_FILTERS, offlineDays: 7 })).toBe("");
  expect(filtersToSearch({ ...DEFAULT_FILTERS, offlineDays: 3 })).toBe("?days=3");
  expect(parseFilters("?days=3").offlineDays).toBe(3);
});
