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
    sponsor: "category:casino",
    sort: "name",
    dir: "desc",
  };
  expect(parseFilters(filtersToSearch(filters))).toEqual(filters);
});

test("untouched filters leave the address bar bare", () => {
  expect(filtersToSearch(DEFAULT_FILTERS)).toBe("");
});

test("garbage in the address bar falls back to the defaults", () => {
  expect(parseFilters("?game=abc&min=-5&max=x&sort=zzz&dir=up&lang=&sponsor=category:nope")).toEqual(DEFAULT_FILTERS);
});

test("a sort column brings its own direction unless the link says otherwise", () => {
  expect(parseFilters("?sort=name").dir).toBe("asc");
  expect(parseFilters("?sort=name&dir=desc").dir).toBe("desc");
  expect(parseFilters("?game=33214").game).toEqual({ id: "33214", name: "33214" });
});
