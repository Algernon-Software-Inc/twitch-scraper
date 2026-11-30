import { useCallback, useEffect, useReducer, useRef } from "react";
import { api, errorMessage } from "@/lib/api";
import { addStreams, ANY_CATEGORY, ANY_CATEGORY_OFFLINE_PAGES, ANY_CATEGORY_PAGES, serverFiltered, SIDECAR_LANGUAGES, tally, type OfflineDays } from "@/lib/dashboard";
import type { Category, Source, Stream, StreamsPage } from "@/lib/types";

export type Phase = "idle" | "loading" | "done" | "error";

// What the last full load asked Twitch for, so the page can tell when a changed filter needs a refresh.
export type AppliedLoad = { langs: ReadonlySet<string>; offline: boolean; days: OfflineDays };

export type StreamsState = {
  streams: ReadonlyMap<string, Stream>; // streamer id -> stream, the rows on screen
  now: number; // when `streams` last changed, so "live for" stays consistent with the rows
  loadedGame: string; // id of the category `streams` belongs to
  refreshing: boolean; // reloading the category already on screen: keep its rows until the new load is whole
  found: number; // streamers fetched so far by the load in flight
  phase: Phase;
  error: string;
  updatedAt: string;
  source: Source;
  complete: boolean; // false when the data source can only return its first page
  languageFacets: ReadonlyMap<string, number>; // all languages from the last unfiltered load, so chips stay usable with server filtering
  languages: readonly string[]; // every language the sidecar can select; empty in Helix mode
  loadedLanguages: ReadonlySet<string>; // language pages fetched by Load more, so repeats do not refetch
  perLanguageLimit: number; // first-page cap reported by the sidecar (100 for GraphQL)
  applied: AppliedLoad | null;
};

export const initialState: StreamsState = {
  streams: new Map(),
  now: 0,
  loadedGame: "",
  refreshing: false,
  found: 0,
  phase: "idle",
  error: "",
  updatedAt: "",
  source: "helix",
  complete: true,
  languageFacets: new Map(),
  languages: [],
  loadedLanguages: new Set(),
  perLanguageLimit: 30,
  applied: null,
};

type Action =
  | { type: "load-start"; gameId: string; refreshing: boolean; applied: AppliedLoad }
  | { type: "page"; found: number; source: Source; complete: boolean; perLanguageLimit: number }
  | { type: "rows"; streams: ReadonlyMap<string, Stream>; now: number }
  | { type: "load-done"; streams: ReadonlyMap<string, Stream>; facets: ReadonlyMap<string, number> | null; now: number; updatedAt: string }
  | { type: "load-error"; error: string }
  | { type: "languages"; codes: readonly string[] }
  | { type: "more-start" }
  | { type: "more-done"; batch: readonly string[]; streams: Stream[]; source: Source; perLanguageLimit?: number; now: number; updatedAt: string }
  | { type: "more-error"; error: string };

export function reducer(state: StreamsState, action: Action): StreamsState {
  switch (action.type) {
    case "load-start":
      return {
        ...state,
        // A refresh keeps the rows on screen until the new load is whole.
        streams: action.refreshing ? state.streams : new Map(),
        updatedAt: action.refreshing ? state.updatedAt : "",
        languageFacets: state.loadedGame === action.gameId ? state.languageFacets : new Map(),
        loadedLanguages: new Set(),
        loadedGame: action.gameId,
        applied: action.applied,
        refreshing: action.refreshing,
        found: 0,
        phase: "loading",
        error: "",
      };
    case "page":
      return { ...state, found: action.found, source: action.source, complete: action.complete, perLanguageLimit: action.perLanguageLimit };
    case "rows":
      return { ...state, streams: action.streams, now: action.now };
    case "load-done":
      return {
        ...state,
        streams: action.streams,
        languageFacets: action.facets ?? state.languageFacets,
        now: action.now,
        updatedAt: action.updatedAt,
        refreshing: false,
        phase: "done",
      };
    case "load-error":
      return { ...state, refreshing: false, phase: "error", error: action.error };
    case "languages":
      return { ...state, languages: action.codes };
    case "more-start":
      return { ...state, refreshing: true, found: state.streams.size, phase: "loading", error: "" };
    case "more-done": {
      const streams = new Map(state.streams);
      addStreams(streams, action.streams);
      const languageFacets = new Map(state.languageFacets);
      for (const [code, count] of tally(action.streams)) languageFacets.set(code, Math.max(languageFacets.get(code) ?? 0, count));
      return {
        ...state,
        streams,
        languageFacets,
        loadedLanguages: new Set([...state.loadedLanguages, ...action.batch]),
        source: action.source,
        perLanguageLimit: action.perLanguageLimit ?? state.perLanguageLimit,
        complete: false,
        now: action.now,
        updatedAt: action.updatedAt,
        refreshing: false,
        found: streams.size,
        phase: "done",
      };
    }
    case "more-error":
      return { ...state, refreshing: false, found: state.streams.size, phase: "error", error: action.error };
  }
}

export function canLoadMore(state: StreamsState, game: Category | null, langs: ReadonlySet<string>): boolean {
  return (
    game !== null &&
    serverFiltered(state.source) &&
    langs.size === 0 &&
    state.streams.size > 0 &&
    state.phase !== "loading" &&
    state.phase !== "error" &&
    state.loadedLanguages.size < (state.languages.length || SIDECAR_LANGUAGES)
  );
}

const MORE_LANGUAGES = 6;
// Twitch returns at most 600 broadcasts per listing, so recent streamers are read from several listings that overlap little:
// newest and most viewed of the last day, and for longer windows the same of the last week. They run side by side.
const offlinePasses = (days: number) =>
  (days > 1 ? ["day", "week"] : ["day"]).flatMap((period) => ["time", "views"].map((sort) => ({ period, sort })));
// Pages arrive without followers and contacts; this many enrichment requests run at once while the next pages load.
const ENRICH_PARALLEL = 3;
const clock = () => new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });

type LoadTarget = { game: Category | null; langs: ReadonlySet<string>; includeOffline?: boolean; offlineDays?: OfflineDays };

// Fills followers, contacts and sponsors into `into` in parallel, so slow enrichment never holds up the next page.
function enricher(signal: AbortSignal, into: Map<string, Stream>) {
  const running = new Set<Promise<void>>();
  let failure: unknown;
  return {
    async add(batch: readonly Stream[]) {
      while (running.size >= ENRICH_PARALLEL) await Promise.race(running);
      if (failure) throw failure;
      if (!batch.length) return;
      const job: Promise<void> = fetch("/api/enrich", { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(batch), signal })
        .then(async (res) => {
          if (res.status === 401) window.location.assign("/login");
          const body = (await res.json().catch(() => ({}))) as { streams?: Stream[]; error?: string };
          if (!res.ok || !body.streams) throw new Error(body.error ?? `The request failed (HTTP ${res.status}).`);
          for (const stream of body.streams) if (into.has(stream.id)) into.set(stream.id, stream);
        })
        .catch((error) => {
          if (!signal.aborted) failure ??= error;
        })
        .finally(() => running.delete(job));
      running.add(job);
    },
    async done() {
      await Promise.all(running);
      if (failure) throw failure;
    },
  };
}

// Owns the rows on screen. `load` and `loadMore` always read the latest props and state through
// `live`, because they run from timers and observers that outlive the render that created them.
export function useStreams(game: Category | null, langs: ReadonlySet<string>, includeOffline: boolean, offlineDays: OfflineDays) {
  const [state, dispatch] = useReducer(reducer, initialState);
  const live = useRef({ game, langs, includeOffline, offlineDays, state });
  useEffect(() => {
    live.current = { game, langs, includeOffline, offlineDays, state };
  });
  // Starting any request aborts the one in flight, so a late answer can never overwrite newer rows.
  const inflight = useRef<AbortController | null>(null);
  useEffect(() => () => inflight.current?.abort(), []);

  // The Selenium sidecar exposes every language its category checkbox can select.
  // Helix mode has no such route, so fall back to languages seen in the data.
  const loadLanguages = useCallback(async (): Promise<readonly string[]> => {
    try {
      const items = await api<{ code?: string }[]>("/api/languages");
      if (!Array.isArray(items) || !items.length) return [];
      const codes = items.flatMap((item) => (item.code ? [item.code] : []));
      dispatch({ type: "languages", codes });
      return codes;
    } catch {
      // Dynamic chips from loaded streams are enough in Helix mode.
      return [];
    }
  }, []);

  // Twitch filters recent broadcasts by one language only; several chosen languages are filtered here instead.
  const singleLanguage = (langs: ReadonlySet<string>) => (langs.size === 1 ? [...langs][0] : "");

  // Reads the category's recent broadcasts into `into`, one listing per pass, until Twitch runs out of pages.
  async function walkOffline(
    game: Category,
    lang: string,
    days: number,
    into: Map<string, Stream>,
    signal: AbortSignal,
    onPage: (found: number) => void,
    pool: ReturnType<typeof enricher>,
  ) {
    await Promise.all(
      offlinePasses(days).map(async ({ period, sort }) => {
        let cursor = "";
        do {
          const page = await api<StreamsPage>(
            `/api/streams?game_id=${game.id}&offline=1&fast=1&days=${days}&period=${period}&sort=${sort}${lang ? `&lang=${encodeURIComponent(lang)}` : ""}${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`,
            signal,
          );
          if (signal.aborted) return;
          // A channel that is live now keeps its live row; one with several broadcasts keeps the first seen.
          const fresh = page.streams.filter((stream) => !into.has(stream.id));
          for (const stream of fresh) into.set(stream.id, stream);
          cursor = page.cursor ?? "";
          onPage(into.size);
          await pool.add(fresh);
        } while (cursor);
      }),
    );
  }

  // Twitch cannot list recent broadcasts without a category, so "any category" reads the most-watched recent
  // broadcasts of today's top categories instead: a couple of pages each, by views.
  async function walkOfflineTopCategories(
    lang: string,
    days: number,
    into: Map<string, Stream>,
    signal: AbortSignal,
    onPage: (found: number) => void,
    pool: ReturnType<typeof enricher>,
  ) {
    const queue = [...(await api<Category[]>("/api/categories", signal))];
    const period = days > 1 ? "week" : "day";
    const worker = async () => {
      for (let category = queue.shift(); category; category = queue.shift()) {
        let cursor = "";
        for (let pageNumber = 0; pageNumber < ANY_CATEGORY_OFFLINE_PAGES; pageNumber++) {
          const page = await api<StreamsPage>(
            `/api/streams?game_id=${category.id}&offline=1&fast=1&days=${days}&period=${period}&sort=views${lang ? `&lang=${encodeURIComponent(lang)}` : ""}${cursor ? `&after=${encodeURIComponent(cursor)}` : ""}`,
            signal,
          );
          if (signal.aborted) return;
          const fresh = page.streams.filter((stream) => !into.has(stream.id));
          for (const stream of fresh) into.set(stream.id, stream);
          cursor = page.cursor ?? "";
          onPage(into.size);
          await pool.add(fresh);
          if (!cursor) break;
        }
      }
    };
    await Promise.all(Array.from({ length: 4 }, worker));
  }

  // Walks every page of the category. Twitch can return a short page while more remain,
  // so only a missing cursor ends the walk.
  const load = useCallback(
    async (target: LoadTarget = live.current) => {
      const { game, langs } = target;
      if (!game) return;
      const { state } = live.current;
      const refreshing = state.loadedGame === game.id && state.streams.size > 0;
      inflight.current?.abort();
      const { signal } = (inflight.current = new AbortController());
      const offline = target.includeOffline ?? live.current.includeOffline;
      dispatch({ type: "load-start", gameId: game.id, refreshing, applied: { langs, offline, days: target.offlineDays ?? live.current.offlineDays } });

      const next = new Map<string, Stream>();
      const lang = langs.size ? `&lang=${encodeURIComponent([...langs].join(","))}` : "";
      const pool = enricher(signal, next);
      let source: Source = "helix";
      let after = "";
      let drawn = false;
      let pages = 0;
      // Rebuilding thousands of rows after every page would stall the tab, so loading redraws twice a second at most.
      let timer: number | undefined;
      const publish = () => {
        timer = undefined;
        if (!signal.aborted) dispatch({ type: "rows", streams: new Map(next), now: Date.now() });
      };

      try {
        do {
          const page = await api<StreamsPage>(`/api/streams?game_id=${game.id}&fast=1${lang}${after ? `&after=${encodeURIComponent(after)}` : ""}`, signal);
          if (signal.aborted) return;
          source = page.source ?? "helix";
          addStreams(next, page.streams);
          // Only Helix pages come without followers and contacts; the sidecar sources already carry what they have.
          if (!serverFiltered(source)) await pool.add(page.streams);
          after = page.cursor ?? "";
          dispatch({ type: "page", found: next.size, source, complete: page.complete ?? true, perLanguageLimit: page.perLanguageLimit ?? 30 });
          if (!refreshing) {
            if (!drawn) {
              drawn = true;
              publish();
            } else if (after && timer === undefined) {
              timer = window.setTimeout(publish, 500);
            }
          }
        } while (after && !(game.id === ANY_CATEGORY.id && ++pages >= ANY_CATEGORY_PAGES));
        // Offline channels only exist for Helix: the sidecar sources cannot list them.
        if (offline && !serverFiltered(source)) {
          const days = target.offlineDays ?? live.current.offlineDays;
          const onPage = (found: number) => dispatch({ type: "page", found, source, complete: true, perLanguageLimit: 30 });
          if (game.id === ANY_CATEGORY.id) await walkOfflineTopCategories(singleLanguage(langs), days, next, signal, onPage, pool);
          else await walkOffline(game, singleLanguage(langs), days, next, signal, onPage, pool);
          if (signal.aborted) return;
        }
        await pool.done();
        if (signal.aborted) return;
        // The last page is about to replace the rows, so a pending redraw is moot.
        window.clearTimeout(timer);
        dispatch({
          type: "load-done",
          streams: next,
          facets: langs.size ? null : tally(next.values()),
          now: Date.now(),
          updatedAt: clock(),
        });
        if (serverFiltered(source) && !state.languages.length) void loadLanguages();
      } catch (error) {
        if (!signal.aborted) dispatch({ type: "load-error", error: errorMessage(error) });
      } finally {
        window.clearTimeout(timer);
      }
    },
    [loadLanguages],
  );

  // Selenium sees at most 30 streams per language page. Load the next untouched
  // language pages and merge them, so "Load more" widens the list without
  // restarting the category load.
  const loadMore = useCallback(async () => {
    const ready = () => canLoadMore(live.current.state, live.current.game, live.current.langs);
    if (!ready()) return;
    const codes = live.current.state.languages.length ? live.current.state.languages : await loadLanguages();
    // The category or filters may have changed while the language list loaded.
    if (!ready() || !live.current.game) return;
    const { game } = live.current;
    const batch = codes.filter((code) => !live.current.state.loadedLanguages.has(code)).slice(0, MORE_LANGUAGES);
    if (!batch.length) return;

    inflight.current?.abort();
    const { signal } = (inflight.current = new AbortController());
    dispatch({ type: "more-start" });
    try {
      const page = await api<StreamsPage>(`/api/streams?game_id=${game.id}&lang=${encodeURIComponent(batch.join(","))}`, signal);
      if (signal.aborted) return;
      dispatch({
        type: "more-done",
        batch,
        streams: page.streams,
        source: page.source ?? "selenium",
        perLanguageLimit: page.perLanguageLimit,
        now: Date.now(),
        updatedAt: clock(),
      });
    } catch (error) {
      if (!signal.aborted) dispatch({ type: "more-error", error: errorMessage(error) });
    }
  }, [loadLanguages]);


  return { state, load, loadMore };
}
