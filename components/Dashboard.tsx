"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyFilters,
  DEFAULT_DIR,
  DEFAULT_FILTERS,
  filtersToSearch,
  languageName,
  parseFilters,
  serverFiltered,
  SIDECAR_LANGUAGES,
  sortStreams,
  type Filters,
  type SortKey,
} from "@/lib/dashboard";
import { localOpenedIds, recordLocalOpen } from "@/lib/localHistory";
import { SPONSOR_CATEGORIES } from "@/lib/sponsors";
import type { Category, SponsorCategory, Stream } from "@/lib/types";
import { CategoryPicker } from "./CategoryPicker";
import { LanguageMenu } from "./LanguageMenu";
import { MoreSentinel } from "./MoreSentinel";
import { Notice, describeNotice, type NoticeAction } from "./Notice";
import { RangeFields } from "./RangeFields";
import { SponsorFilter } from "./SponsorFilter";
import { StreamTable } from "./StreamTable";
import { Summary } from "./Summary";
import { canLoadMore, useStreams } from "./useStreams";

export function Dashboard() {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const { game, min, max, minFollowers, maxFollowers, hideOpened, includeOffline, langs, sponsor, sort, dir } = filters;
  // The URL is only known in the browser, so the results stay blank until it has been read.
  const [ready, setReady] = useState(false);
  const fromUrl = useRef<Filters | null>(null);
  // Bumped to remount the viewer inputs when the numbers change from outside them.
  const [rangeKey, setRangeKey] = useState(0);
  const [langEdits, setLangEdits] = useState(0);
  // Streamers whose Twitch or Telegram link was clicked, as stored in the database.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const browserOnly = useRef(false);
  const openedRef = useRef(opened);
  openedRef.current = opened;
  const categoryInput = useRef<HTMLInputElement>(null);
  const controls = useRef<HTMLFormElement>(null);
  const { state, load, loadMore, loadMoreOffline, reloadFiltered } = useStreams(game, langs, includeOffline);

  useEffect(() => {
    const parsed = parseFilters(window.location.search);
    fromUrl.current = parsed;
    setFilters(parsed);
    setRangeKey((key) => key + 1);
    setReady(true);
    void load(parsed);
  }, [load]);

  // The table header sticks just under the filter panel, so it needs the panel's height.
  useEffect(() => {
    const panel = controls.current;
    if (!panel) return;
    const publish = () => document.documentElement.style.setProperty("--controls-h", `${panel.offsetHeight}px`);
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(panel);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    fetch("/api/opened")
      .then(async (res) => {
        if (res.status === 401) return window.location.assign("/login");
        // No server database: the history lives in this browser.
        if (res.status === 503) {
          browserOnly.current = true;
          return setOpened((prev) => new Set([...prev, ...localOpenedIds()]));
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
        const body = (await res.json()) as { ids: string[] };
        setOpened((prev) => new Set([...prev, ...body.ids]));
      })
      .catch((error) => console.error("Could not load opened streamers:", error));
  }, []);

  // Mark at once, then save; a failed save takes the mark back so it never claims more than the database holds.
  const markOpened = useCallback((stream: Stream, via: "twitch" | "telegram") => {
    const isNew = !openedRef.current.has(stream.id);
    if (isNew) setOpened((prev) => new Set(prev).add(stream.id));
    if (browserOnly.current) return recordLocalOpen(stream, via);
    fetch("/api/opened", {
      method: "POST",
      headers: { "Content-Type": "application/json" },
      body: JSON.stringify({ id: stream.id, login: stream.login, name: stream.name, via }),
      keepalive: true,
    })
      .then((res) => {
        if (res.status === 503) {
          browserOnly.current = true;
          return recordLocalOpen(stream, via);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      })
      .catch((error) => {
        console.error("Could not save the opened streamer:", error);
        if (isNew)
          setOpened((prev) => {
            const next = new Set(prev);
            next.delete(stream.id);
            return next;
          });
      });
  }, []);

  const signOut = async () => {
    await fetch("/api/logout", { method: "POST" });
    window.location.assign("/login");
  };

  // Keep the address bar in step with the filters, so a view can be bookmarked or shared.
  useEffect(() => {
    if (!ready || filters === fromUrl.current) return;
    window.history.replaceState(null, "", filtersToSearch(filters) || window.location.pathname);
  }, [ready, filters]);

  // Wait for a pause in chip clicks before asking the server for another language mix.
  useEffect(() => {
    if (langEdits === 0) return;
    const timer = window.setTimeout(reloadFiltered, 150);
    return () => window.clearTimeout(timer);
  }, [langEdits, reloadFiltered]);

  const view = useMemo(() => {
    const all = [...state.streams.values()];
    const { shown, counts, totals } = applyFilters(all, { min, max, minFollowers, maxFollowers, langs, sponsor }, hideOpened ? opened : undefined);
    sortStreams(shown, sort, dir);
    return { total: all.length, shown, counts, totals, viewers: shown.reduce((sum, s) => sum + s.viewers, 0) };
  }, [state.streams, min, max, minFollowers, maxFollowers, hideOpened, opened, langs, sponsor, sort, dir]);

  const sponsorFacets = useMemo(() => {
    const any = new Set<string>();
    const brands = new Map<string, { id: string; name: string; streams: Set<string> }>();
    const categories = new Map<SponsorCategory, Set<string>>();
    for (const stream of state.streams.values()) {
      const sponsors = stream.sponsors ?? [];
      if (sponsors.length) any.add(stream.id);
      for (const sponsor of sponsors) {
        const brand = brands.get(sponsor.id) ?? { id: sponsor.id, name: sponsor.name, streams: new Set<string>() };
        brand.streams.add(stream.id);
        brands.set(sponsor.id, brand);
        for (const category of sponsor.categories) {
          const ids = categories.get(category) ?? new Set<string>();
          ids.add(stream.id);
          categories.set(category, ids);
        }
      }
    }
    return {
      any: any.size,
      categories: SPONSOR_CATEGORIES.map((id) => ({ id, count: categories.get(id)?.size ?? 0 })),
      brands: [...brands.values()]
        .map(({ id, name, streams }) => ({ id, name, count: streams.size }))
        .sort((a, b) => a.name.localeCompare(b.name)),
    };
  }, [state.streams]);

  const choose = (category: Category) => {
    setFilters((f) => ({ ...f, game: category }));
    void load({ game: category, langs });
  };

  const setRange = useCallback((low: number | null, high: number | null) => setFilters((f) => ({ ...f, min: low, max: high })), []);
  const setFollowerRange = useCallback(
    (low: number | null, high: number | null) => setFilters((f) => ({ ...f, minFollowers: low, maxFollowers: high })),
    [],
  );

  const toggleLanguage = useCallback((code: string, checked: boolean) => {
    setFilters((f) => {
      const next = new Set(f.langs);
      if (checked) next.add(code);
      else next.delete(code);
      return { ...f, langs: next };
    });
    setLangEdits((n) => n + 1);
  }, []);

  const toggleOffline = (checked: boolean) => {
    setFilters((f) => ({ ...f, includeOffline: checked }));
    void load({ game, langs, includeOffline: checked });
  };

  const sortBy = useCallback((key: SortKey) => {
    setFilters((f) => (f.sort === key ? { ...f, dir: f.dir === "asc" ? "desc" : "asc" } : { ...f, sort: key, dir: DEFAULT_DIR[key] }));
  }, []);

  const clearFilters = () => {
    setFilters((f) => ({ ...f, min: null, max: null, minFollowers: null, maxFollowers: null, hideOpened: false, langs: new Set(), sponsor: null }));
    setRangeKey((key) => key + 1);
    if (serverFiltered(state.source)) void load({ game, langs: new Set() });
  };

  const note = ready ? describeNotice(game, state, langs, view.total, view.shown.length) : null;
  const onNoticeAction = (action: NoticeAction) => {
    if (action === "choose") categoryInput.current?.focus();
    else if (action === "retry") void load();
    else if (action === "more") void loadMore();
    else clearFilters();
  };

  const loading = state.phase === "loading";
  const skeleton = loading && view.shown.length === 0;
  const invalidRange = min !== null && max !== null && min > max;
  const invalidFollowers = minFollowers !== null && maxFollowers !== null && minFollowers > maxFollowers;
  const moreVisible = game !== null && serverFiltered(state.source) && state.streams.size > 0 && state.phase !== "error";
  const totalLanguages = state.languages.length || SIDECAR_LANGUAGES;
  const moreStatus = loading
    ? "Loading more streamers…"
    : langs.size
      ? `No deeper pages for ${[...langs].map(languageName).join(", ")}; Twitch returns up to 100 channels per language. Clear the language filter to load more languages.`
      : state.loadedLanguages.size >= totalLanguages
        ? `All ${totalLanguages} language pages loaded. Each page is capped at 100 channels.`
        : "Scroll to load more streamers";

  return (
    <>
      <title>{game ? `${game.name}, live Twitch streamers` : "Live Twitch streamers by category"}</title>
      <a className="skip" href="#results">
        Skip to results
      </a>

      <header className="bar">
        <div className="container">
          <h1 id="title">{game ? `${game.name}, live now` : "Live Twitch streamers"}</h1>
          <button type="button" className="btn bar__signout" onClick={signOut}>
            Sign out
          </button>
        </div>
      </header>

      <main className="container">
        <noscript>
          <p className="notice__body">This dashboard needs JavaScript to load streamers.</p>
        </noscript>

        <h2 className="visually-hidden">Filters</h2>
        <form className="controls" id="filters" ref={controls} noValidate>
          <CategoryPicker selected={game} onSelect={choose} inputRef={categoryInput} />
          <RangeFields key={rangeKey} noun="viewers" prefix="" helpId="viewers-help" min={min} max={max} invalid={invalidRange} onChange={setRange} />
          <RangeFields
            key={`f${rangeKey}`}
            noun="followers"
            prefix="f"
            helpId="viewers-help"
            min={minFollowers}
            max={maxFollowers}
            invalid={invalidFollowers}
            onChange={setFollowerRange}
          />
          <LanguageMenu
            langs={langs}
            languages={state.languages}
            counts={view.counts}
            totals={state.languageFacets.size ? state.languageFacets : view.totals}
            source={state.source}
            onToggle={toggleLanguage}
          />
          <SponsorFilter
            value={sponsor}
            any={sponsorFacets.any}
            categories={sponsorFacets.categories}
            brands={sponsorFacets.brands}
            onChange={(value) => setFilters((f) => ({ ...f, sponsor: value }))}
          />
          <div className="field f-hide">
            <label className="check">
              <input type="checkbox" checked={includeOffline} onChange={(event) => toggleOffline(event.target.checked)} /> Include streamers who are offline now
            </label>
            <label className="check">
              <input
                type="checkbox"
                checked={hideOpened}
                onChange={(event) => setFilters((f) => ({ ...f, hideOpened: event.target.checked }))}
              />{" "}
              Hide streamers I have already opened
            </label>
          </div>
          <p className="help h-viewers" id="viewers-help" aria-live="polite" data-error={invalidRange || invalidFollowers ? "" : undefined}>
            {invalidRange || invalidFollowers ? "Min is above max, so nothing can match. Lower min or raise max." : ""}
          </p>
        </form>

        <section className="results" id="results" aria-labelledby="results-title" tabIndex={-1}>
          <h2 className="visually-hidden" id="results-title">
            Streamers
          </h2>

          <Summary
            total={view.total}
            shown={view.shown.length}
            viewers={view.viewers}
            updatedAt={state.updatedAt}
            phase={state.phase}
            found={state.found}
            showRefresh={game !== null && note?.action !== "retry"}
            onRefresh={load}
          />
          <Notice note={note} onAction={onNoticeAction} />
          {(skeleton || view.shown.length > 0) && (
            <StreamTable rows={view.shown} now={state.now} sort={sort} dir={dir} loading={loading} stale={state.refreshing} opened={opened} showStatus={includeOffline} onOpen={markOpened} onSort={sortBy} />
          )}
          {(state.offlineMore || canLoadMore(state, game, langs)) && (
            <div className="more-actions">
              <button type="button" className="btn" onClick={() => void (state.offlineMore ? loadMoreOffline() : loadMore())} disabled={loading} aria-busy={loading}>
                {loading ? "Loading…" : state.offlineMore ? "Search for more offline streamers" : "Load more"}
              </button>
            </div>
          )}
          <MoreSentinel
            visible={moreVisible}
            status={moreStatus}
            armed={canLoadMore(state, game, langs)}
            phase={state.phase}
            onMore={loadMore}
          />
        </section>
      </main>
    </>
  );
}
