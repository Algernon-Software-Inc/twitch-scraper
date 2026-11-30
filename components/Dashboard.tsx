"use client";

import { useCallback, useEffect, useMemo, useRef, useState } from "react";
import {
  wantsOffline,
  streamContacts,
  type StatusToken,
  applyFilters,
  DEFAULT_DIR,
  DEFAULT_FILTERS,
  filtersToSearch,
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
import type { ContactKind } from "@/lib/types";
import { localOpenedIds, recordLocalOpen, removeLocalOpen } from "@/lib/localHistory";
import { SPONSOR_CATEGORIES } from "@/lib/sponsors";
import type { Category, SponsorCategory, Stream } from "@/lib/types";
import { CategoryPicker } from "./CategoryPicker";
import { ContactFilter } from "./ContactFilter";
import { LanguageMenu } from "./LanguageMenu";
import { MoreSentinel } from "./MoreSentinel";
import { Notice, describeNotice, type NoticeAction } from "./Notice";
import { RangeFields } from "./RangeFields";
import { SponsorFilter } from "./SponsorFilter";
import { StatusMenu } from "./StatusMenu";
import { StreamTable } from "./StreamTable";
import { Summary } from "./Summary";
import { canLoadMore, useStreams } from "./useStreams";

export function Dashboard() {
  const [filters, setFilters] = useState<Filters>(DEFAULT_FILTERS);
  const { game, min, max, minFollowers, maxFollowers, hideOpened, includeOffline, offlineDays, langs, sponsors: sponsorFilter, status, contacts: contactFilter, sorts } = filters;
  // The URL is only known in the browser, so the results stay blank until it has been read.
  const [ready, setReady] = useState(false);
  const fromUrl = useRef<Filters | null>(null);
  // Bumped to remount the viewer inputs when the numbers change from outside them.
  const [rangeKey, setRangeKey] = useState(0);
  // Streamers whose Twitch or Telegram link was clicked, as stored in the database.
  const [opened, setOpened] = useState<ReadonlySet<string>>(new Set());
  const browserOnly = useRef(false);
  const openedRef = useRef(opened);
  openedRef.current = opened;
  const categoryInput = useRef<HTMLInputElement>(null);
  const controls = useRef<HTMLFormElement>(null);
  const summaryBar = useRef<HTMLDivElement>(null);
  const header = useRef<HTMLElement>(null);
  const { state, load, loadMore } = useStreams(game, langs, includeOffline, offlineDays);

  useEffect(() => {
    const parsed = parseFilters(window.location.search);
    fromUrl.current = parsed;
    setFilters(parsed);
    setRangeKey((key) => key + 1);
    setReady(true);
    void load(parsed);
  }, [load]);

  // Everything above the table sticks in a stack: header, filter panel, summary, then the table header under all three,
  // so each needs the heights of those above it.
  useEffect(() => {
    const bar = header.current;
    const panel = controls.current;
    const summary = summaryBar.current;
    if (!bar || !panel || !summary) return;
    const root = document.documentElement.style;
    const publish = () => {
      root.setProperty("--bar-h", `${bar.offsetHeight}px`);
      root.setProperty("--controls-h", `${panel.offsetHeight}px`);
      root.setProperty("--summary-h", `${summary.offsetHeight}px`);
    };
    publish();
    const observer = new ResizeObserver(publish);
    observer.observe(bar);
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

  const view = useMemo(() => {
    const all = [...state.streams.values()];
    const { shown, counts, totals } = applyFilters(all, { min, max, minFollowers, maxFollowers, langs, sponsors: sponsorFilter, status, contacts: contactFilter }, hideOpened ? opened : undefined);
    sortStreams(shown, sorts);
    return { total: all.length, shown, counts, totals, viewers: shown.reduce((sum, s) => sum + s.viewers, 0) };
  }, [state.streams, min, max, minFollowers, maxFollowers, hideOpened, opened, langs, sponsorFilter, status, contactFilter, sorts]);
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

  const contactFacets = useMemo(() => {
    let any = 0;
    let none = 0;
    const kinds = new Map<ContactKind, number>();
    for (const stream of state.streams.values()) {
      const contacts = streamContacts(stream);
      if (contacts.length) any++;
      else none++;
      for (const kind of new Set(contacts.map((contact) => contact.kind))) kinds.set(kind, (kinds.get(kind) ?? 0) + 1);
    }
    return { any, none, kinds };
  }, [state.streams]);

  const statusCounts = useMemo(() => {
    let offline = 0;
    for (const stream of state.streams.values()) if (stream.live === false) offline++;
    return { live: state.streams.size - offline, offline };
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
  }, []);

  const toggleSponsor = useCallback((token: string, checked: boolean) => {
    setFilters((f) => {
      const next = new Set(f.sponsors);
      if (checked) next.add(token);
      else next.delete(token);
      return { ...f, sponsors: next };
    });
  }, []);

  const toggleContact = useCallback((token: string, checked: boolean) => {
    setFilters((f) => {
      const next = new Set(f.contacts);
      if (checked) next.add(token);
      else next.delete(token);
      return { ...f, contacts: next };
    });
  }, []);

  // Offline rows only exist once loaded: nothing chosen or Offline chosen wants them, "Live" alone does not.
  // The change only marks the page as needing a refresh; Refresh applies it.
  const toggleStatus = (token: StatusToken, checked: boolean) => {
    const next = new Set(status);
    if (checked) next.add(token);
    else next.delete(token);
    setFilters((f) => ({ ...f, status: next, includeOffline: wantsOffline(next) }));
  };

  const changeOfflineDays = (days: OfflineDays) => setFilters((f) => ({ ...f, offlineDays: days }));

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
    setFilters((f) => ({ ...f, min: null, max: null, minFollowers: null, maxFollowers: null, hideOpened: false, includeOffline: true, langs: new Set(), sponsors: new Set(), status: new Set(), contacts: new Set() }));
    setRangeKey((key) => key + 1);
    // Language choices narrow what Twitch returns, so clearing them needs the full list again.
    void load({ game, langs: new Set(), includeOffline: true });
  };

  const note = ready ? describeNotice(game, state, langs, view.total, view.shown.length) : null;
  const onNoticeAction = (action: NoticeAction) => {
    if (action === "choose") categoryInput.current?.focus();
    else if (action === "retry") void load();
    else if (action === "more") void loadMore();
    else clearFilters();
  };

  const loading = state.phase === "loading";

  // Language and offline choices change what Twitch is asked for: until Refresh, the rows on screen may lack them.
  const applied = state.applied;
  const statusPending = applied !== null && includeOffline && (!applied.offline || offlineDays !== applied.days);
  const langsPending =
    applied !== null &&
    (serverFiltered(state.source)
      ? langs.size !== applied.langs.size || [...langs].some((code) => !applied.langs.has(code))
      : applied.langs.size > 0 && [...langs].some((code) => !applied.langs.has(code)));
  const needsRefresh = statusPending || langsPending;
  const skeleton = loading && view.shown.length === 0;
  const invalidRange = min !== null && max !== null && min > max;
  const invalidFollowers = minFollowers !== null && maxFollowers !== null && minFollowers > maxFollowers;
  const hasFilters =
    min !== null || max !== null || minFollowers !== null || maxFollowers !== null || hideOpened || langs.size > 0 || sponsorFilter.size > 0 || status.size > 0 || contactFilter.size > 0;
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

      <header className="bar" ref={header}>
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
            pending={langsPending}
          />
          <SponsorFilter
            selected={sponsorFilter}
            any={sponsorFacets.any}
            categories={sponsorFacets.categories}
            brands={sponsorFacets.brands}
            onToggle={toggleSponsor}
          />
          <StatusMenu
            selected={status}
            live={statusCounts.live}
            offline={statusCounts.offline}
            offlineDays={offlineDays}
            onToggle={toggleStatus}
            onDays={changeOfflineDays}
            pending={statusPending}
          />
          <ContactFilter selected={contactFilter} any={contactFacets.any} none={contactFacets.none} kinds={contactFacets.kinds} onToggle={toggleContact} />
          <div className="field f-hide">
            <label className="check">
              <input type="checkbox" checked={hideOpened} onChange={(event) => setFilters((f) => ({ ...f, hideOpened: event.target.checked }))} /> Hide opened
            </label>
          </div>
          <button type="button" className="btn f-clear" onClick={clearFilters} disabled={!hasFilters}>
            Clear all
          </button>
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
              profiles={state.profiles}
              showRefresh={game !== null && note?.action !== "retry"}
              pending={needsRefresh}
              onRefresh={load}
            />
          </div>
          <Notice note={note} onAction={onNoticeAction} />
          {(skeleton || view.shown.length > 0) && (
            <StreamTable
              rows={view.shown}
              now={state.now}
              sorts={sorts}
              loading={loading}
              stale={state.refreshing}
              opened={opened}
              onOpen={markOpened}
              onUnmark={unmarkOpened}
              onSort={sortBy}
            />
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
