import { expect, test } from "bun:test";
import { initialState, reducer, type AppliedLoad, type StreamsState } from "../components/useStreams";
import type { Stream } from "../lib/types";

const applied: AppliedLoad = { langs: new Set(), offline: false, days: 1 };

const stream = (id: string, viewers: number, language = "en"): Stream => ({
  id,
  login: id,
  name: id,
  viewers,
  language,
  title: "",
  startedAt: null,
});

// A category that finished loading with one streamer, as the page would show it.
const loaded = (): StreamsState =>
  reducer(
    reducer(reducer(initialState, { type: "load-start", gameId: "1", refreshing: false, applied }), {
      type: "load-done",
      streams: new Map([["a", stream("a", 100)]]),
      facets: new Map([["en", 1]]),
      now: 1,
      updatedAt: "10:00",
    }),
    { type: "languages", codes: ["en", "es"] },
  );

test("refreshing the category on screen keeps its rows until the new load is whole", () => {
  const refreshing = reducer(loaded(), { type: "load-start", gameId: "1", refreshing: true, applied });
  expect([...refreshing.streams.keys()]).toEqual(["a"]);
  expect(refreshing.updatedAt).toBe("10:00");
  expect(refreshing.phase).toBe("loading");

  const switched = reducer(loaded(), { type: "load-start", gameId: "2", refreshing: false, applied });
  expect(switched.streams.size).toBe(0);
  expect(switched.updatedAt).toBe("");
  expect(switched.languageFacets.size).toBe(0);
});

test("a failed load keeps what was already fetched", () => {
  const failed = reducer(loaded(), { type: "load-error", error: "Twitch answered HTTP 502." });
  expect(failed.phase).toBe("error");
  expect(failed.error).toBe("Twitch answered HTTP 502.");
  expect(failed.streams.size).toBe(1);
});

test("loading more languages merges a repeated streamer once and remembers the pages", () => {
  const more = reducer(loaded(), {
    type: "more-done",
    batch: ["es"],
    streams: [stream("a", 120), stream("b", 40, "es")],
    source: "graphql",
    now: 2,
    updatedAt: "10:05",
  });
  expect([...more.streams.values()].map((s) => [s.id, s.viewers])).toEqual([["a", 120], ["b", 40]]);
  expect([...more.loadedLanguages]).toEqual(["es"]);
  expect(Object.fromEntries(more.languageFacets)).toEqual({ en: 1, es: 1 });
  expect(more.phase).toBe("done");
});

test("scrape progress does not replace the previous roster before completion", () => {
  const refreshing = reducer(loaded(), { type: "load-start", gameId: "1", refreshing: true, applied });
  const listed = reducer(refreshing, { type: "page", found: 2, source: "helix", complete: true, perLanguageLimit: 30 });
  const checking = reducer(listed, { type: "profiles", checked: 1, unavailable: 0 });
  expect([...checking.streams.keys()]).toEqual(["a"]);
  const done = reducer(checking, { type: "load-done", streams: new Map([["b", stream("b", 50)], ["c", stream("c", 1)]]),
    facets: null, now: 2, updatedAt: "10:05" });
  expect([...done.streams.keys()]).toEqual(["b", "c"]);
});
