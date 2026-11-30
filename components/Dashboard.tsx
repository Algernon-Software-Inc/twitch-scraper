"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  applyFilters,
  DEFAULT_DIR,
  DEFAULT_FILTERS,
  filtersToSearch,
  OFFLINE_DAYS,
  languageName,
  parseFilters,
  serverFiltered,
  SIDECAR_LANGUAGES,
  TWITCH_LANGUAGES,
  sortStreams,
  type Filters,
  type OfflineDays,
  type SortDir,
  type SortKey,
} from "@/lib/dashboard";
import { localOpenedIds, recordLocalOpen, removeLocalOpen } from "@/lib/localHistory";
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
  const { game, min, max, minFollowers, maxFollowers, hideOpened, includeOffline, offlineDays, langs, sponsors: sponsorFilter, sorts } = filters;
  // The URL is only known in the browser, so the results stay blank until it has been read.
  const [ready, setReady] = useState(false);
  const fromUrl = useRef<Filters | null>(null);
  // Bumped to remount the viewer inputs when the numbers change from outside them.
  const [rangeKey, setRangeKey] = useState(0);
  const [langEdits, setLangEdits] = useState(0);
  const [dayEdits, setDayEdits] = useState(0);
  // Streamers whose Twitch or Telegram link was clicked, as stored in the database.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const browserOnly = useRef(false);
  const openedRef = useRef(opened);
  openedRef.current = opened;
  const categoryInput = useRef<HTMLInputElement>(null);
  const controls = useRef<HTMLFormElement>(null);
  const summaryBar = useRef<HTMLDivElement>(null);
  const { state, load, loadMore, reloadFiltered, reloadOffline } = useStreams(game, langs, includeOffline, offlineDays);

  useEffect(() => {
    const parsed = parseFilters(window.location.search);
    fromUrl.current = parsed;
    setFilters(parsed);
    setRangeKey((key) => key + 1);
    setReady(true);
    void load(parsed);
  }, [load]);

  // The summary sticks under the filter panel and the table header under both, so they need those heights.
  useEffect(() => {
    const panel = controls.current;
    const summary = summaryBar.current;
    if (!panel || !summary) return;
    const root = document.documentElement.style;
    const publish = () => {
      root.setProperty("--controls-h", `${panel.offsetHeight}px`);
      root.setProperty("--summary-h", `${summary.offsetHeight}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(panel);
    observer.observe(summary);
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

  // The reverse of marking: forget the streamer. A failed save puts the mark back.
  const unmarkOpened = useCallback((stream: Stream) => {
    const restore = () => setOpened((prev) => new Set(prev).add(stream.id));
    setOpened((prev) => {
      const next = new Set(prev);
      next.delete(stream.id);
      return next;
    });
    if (browserOnly.current) return removeLocalOpen(stream.id);
    fetch(`/api/opened?id=${encodeURIComponent(stream.id)}`, { method: "DELETE" })
      .then((res) => {
        if (res.status === 503) {
          browserOnly.current = true;
          return removeLocalOpen(stream.id);
        }
        if (!res.ok) throw new Error(`HTTP ${res.status}`);
      })
      .catch((error) => {
        console.error("Could not unmark the streamer:", error);
        restore();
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

  useEffect(() => {
    if (dayEdits === 0) return;
    const timer = window.setTimeout(reloadOffline, 150);
    return () => window.clearTimeout(timer);
  }, [dayEdits, reloadOffline]);

  const view = useMemo(() => {
    const all = [...state.streams.values()];
    const { shown, counts, totals } = applyFilters(all, { min, max, minFollowers, maxFollowers, langs, sponsors: sponsorFilter }, hideOpened ? opened : undefined);
    sortStreams(shown, sorts);
    return { total: all.length, shown, counts, totals, viewers: shown.reduce((sum, s) => sum + s.viewers, 0) };
  }, [state.streams, min, max, minFollowers, maxFollowers, hideOpened, opened, langs, sponsorFilter, sorts]);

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

  const toggleSponsor = useCallback((token: string, checked: boolean) => {
    setFilters((f) => {
      const next = new Set(f.sponsors);
      if (checked) next.add(token);
      else next.delete(token);
      return { ...f, sponsors: next };
    });
  }, []);

  const toggleOffline = (checked: boolean) => {
    setFilters((f) => ({ ...f, includeOffline: checked }));
    void load({ game, langs, includeOffline: checked });
  };

  const changeOfflineDays = (days: OfflineDays) => {
    setFilters((f) => ({ ...f, offlineDays: days }));
    if (includeOffline) setDayEdits((n) => n + 1);
  };

  // Every click edits the sort list: a new column goes first in its default direction (so it visibly takes effect),
  // clicking it again reverses it, then drops it (the last remaining sort is only ever reversed back).
  const sortBy = useCallback((key: SortKey) => {
    setFilters((f) => {
      const at = f.sorts.findIndex((s) => s.key === key);
      if (at < 0) return { ...f, sorts: [{ key, dir: DEFAULT_DIR[key] }, ...f.sorts] };
      const isDefault = f.sorts[at]!.dir === DEFAULT_DIR[key];
      if (!isDefault && f.sorts.length > 1) return { ...f, sorts: f.sorts.filter((_, i) => i !== at) };
      const flipped: SortDir = f.sorts[at]!.dir === "asc" ? "desc" : "asc";
      return { ...f, sorts: f.sorts.map((s, i) => (i === at ? { ...s, dir: flipped } : s)) };
    });
  }, []);

  const clearFilters = () => {
    setFilters((f) => ({ ...f, min: null, max: null, minFollowers: null, maxFollowers: null, hideOpened: false, langs: new Set(), sponsors: new Set() }));
    setRangeKey((key) => key + 1);
    // Language choices narrow what Twitch returns, so clearing them needs the full list again.
    void load({ game, langs: new Set() });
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
            languages={state.languages.length ? state.languages : TWITCH_LANGUAGES}
            counts={view.counts}
            totals={state.languageFacets.size ? state.languageFacets : view.totals}
            source={state.source}
            onToggle={toggleLanguage}
          />
          <SponsorFilter
            selected={sponsorFilter}
            any={sponsorFacets.any}
            categories={sponsorFacets.categories}
            brands={sponsorFacets.brands}
            onToggle={toggleSponsor}
          />
          <div className="field f-hide">
            <div className="inline-field">
            <label className="check">
              <input type="checkbox" checked={includeOffline} onChange={(event) => toggleOffline(event.target.checked)} /> Include streamers who are offline now but streamed in the last
            </label>
            <select
              className="input input--inline"
              aria-label="How far back offline streamers are included"
              value={offlineDays}
              disabled={!includeOffline}
              onChange={(event) => changeOfflineDays(Number(event.target.value) as OfflineDays)}
            >
              {OFFLINE_DAYS.map((days) => (
                <option key={days} value={days}>
                  {days === 1 ? "24 hours" : `${days} days`}
                </option>
              ))}
            </select>
            </div>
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

          <div className="summary-bar" ref={summaryBar}>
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
          </div>
          <Notice note={note} onAction={onNoticeAction} />
          {(skeleton || view.shown.length > 0) && (
            <StreamTable rows={view.shown} now={state.now} sorts={sorts} loading={loading} stale={state.refreshing} opened={opened} onOpen={markOpened} onUnmark={unmarkOpened} onSort={sortBy} />
          )}
          {canLoadMore(state, game, langs) && (
            <div className="more-actions">
              <button type="button" className="btn" onClick={() => void loadMore()} disabled={loading} aria-busy={loading}>
                {loading ? "Loading…" : "Load more"}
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
