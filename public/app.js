import { addStreams, applyFilters, sortStreams, languageName, formatDuration } from "./lib.js";

const $ = (id) => document.getElementById(id);
const el = {
  title: $("title"),
  category: $("category"), popup: $("popup"), popupNote: $("popup-note"), options: $("options"),
  min: $("min"), max: $("max"), viewersHelp: $("viewers-help"),
  langs: $("langs"), langsSummary: $("langs-summary"), chips: $("chips"), langsHelp: $("langs-help"),
  readings: $("readings"), shown: $("shown"), total: $("total"), viewers: $("viewers"), updatedReading: $("updated-reading"), updated: $("updated"),
  statusText: $("status-text"), progress: $("progress"), refresh: $("refresh"),
  notice: $("notice"), table: $("ledger"), rows: $("rows"),
  more: $("more-sentinel"), moreStatus: $("more-status"),
};

const number = new Intl.NumberFormat();
const esc = (text) => String(text).replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const telegramLabel = (url) => {
  const path = url.replace(/^https:\/\/t\.me\//, "");
  return /^[A-Za-z0-9_]+$/.test(path) ? `@${path}` : `t.me/${path}`;
};
const setText = (node, text) => {
  if (node.textContent !== text) node.textContent = text;
};

const DEFAULT_DIR = { viewers: "desc", live: "desc", name: "asc", language: "asc" };
const state = {
  game: null, // { id, name }
  min: null,
  max: null,
  langs: new Set(),
  sort: "viewers",
  dir: "desc",
  streams: new Map(), // streamer id -> stream, the rows on screen
  loadedGame: "", // id of the category `streams` belongs to
  refreshing: false, // reloading the category already on screen: keep its rows until the new load is whole
  found: 0, // streamers fetched so far by the load in flight
  phase: "idle", // idle | loading | done | error
  error: "",
  updatedAt: "",
  source: "helix", // helix | selenium
  complete: true, // false when the data source can only return its first page
  languageFacets: new Map(), // all languages from the last unfiltered load, so chips stay usable with server filtering
  languages: [], // every language the sidecar can select; empty in Helix mode
  loadedLanguages: new Set(), // language pages fetched by Load more, so repeats do not refetch
  perLanguageLimit: 30, // first-page cap reported by the sidecar (100 for GraphQL)
};

const serverFiltered = () => state.source === "selenium" || state.source === "graphql";

// ---- State in the URL, so a filtered view can be bookmarked or shared ----

function readUrl() {
  const q = new URLSearchParams(location.search);
  const bound = (key) => {
    const n = Number(q.get(key));
    return q.get(key) && Number.isInteger(n) && n >= 0 ? n : null;
  };
  const game = q.get("game") ?? "";
  if (/^\d+$/.test(game)) state.game = { id: game, name: q.get("name") || game };
  state.min = bound("min");
  state.max = bound("max");
  state.langs = new Set((q.get("lang") ?? "").split(",").filter(Boolean));
  if (Object.hasOwn(DEFAULT_DIR, q.get("sort") ?? "")) {
    state.sort = q.get("sort");
    state.dir = DEFAULT_DIR[state.sort];
  }
  if (q.get("dir") === "asc" || q.get("dir") === "desc") state.dir = q.get("dir");
}

function writeUrl() {
  const q = new URLSearchParams();
  if (state.game) {
    q.set("game", state.game.id);
    q.set("name", state.game.name);
  }
  if (state.min !== null) q.set("min", state.min);
  if (state.max !== null) q.set("max", state.max);
  if (state.langs.size) q.set("lang", [...state.langs].join(","));
  if (state.sort !== "viewers" || state.dir !== "desc") {
    q.set("sort", state.sort);
    q.set("dir", state.dir);
  }
  history.replaceState(null, "", q.size ? `?${q}` : location.pathname);
}

// ---- Talking to the local server ----

async function api(path) {
  let res;
  try {
    res = await fetch(path);
  } catch {
    throw new Error("Could not reach the dashboard server. Is it still running?");
  }
  const body = await res.json().catch(() => ({}));
  if (!res.ok) throw new Error(body.error ?? `The request failed (HTTP ${res.status}).`);
  return body;
}

// The Selenium sidecar exposes every language its category checkbox can select.
// Helix mode has no such route, so fall back to languages seen in the data.
async function loadLanguages() {
  try {
    const items = await api("/api/languages");
    if (!Array.isArray(items) || !items.length) return state.languages;
    state.languages = items.map((item) => item.code).filter(Boolean);
    render();
  } catch {
    // Dynamic chips from loaded streams are enough in Helix mode.
  }
  return state.languages;
}

// Walks every page of the category. Twitch can return a short page while more remain,
// so only a missing cursor ends the walk.
let run = 0;
let moreRun = 0;
async function load() {
  if (!state.game) return;
  const mine = ++run;
  moreRun++;
  state.loadedLanguages = new Set();
  const next = new Map();
  state.refreshing = state.loadedGame === state.game.id && state.streams.size > 0;
  if (!state.refreshing) {
    state.streams = next;
    state.updatedAt = "";
  }
  if (state.loadedGame !== state.game.id) state.languageFacets = new Map();
  state.loadedGame = state.game.id;
  state.found = 0;
  state.phase = "loading";
  state.error = "";
  render();
  let after = "";
  let drawn = false;
  const lang = state.langs.size ? `&lang=${encodeURIComponent([...state.langs].join(","))}` : "";
  try {
    do {
      const page = await api(`/api/streams?game_id=${state.game.id}${lang}${after ? `&after=${encodeURIComponent(after)}` : ""}`);
      if (mine !== run) return;
      state.source = page.source ?? "helix";
      state.complete = page.complete ?? true;
      state.perLanguageLimit = page.perLanguageLimit ?? 30;
      addStreams(next, page.streams);
      state.found = next.size;
      after = page.cursor ?? "";
      if (state.refreshing) setText(el.progress, ` ${number.format(state.found)} found so far`);
      else if (!drawn) {
        drawn = true;
        render();
      } else if (after) schedule();
    } while (after);
    state.streams = next;
    if (!state.langs.size) {
      state.languageFacets = applyFilters([...next.values()], { min: null, max: null, langs: new Set() }).totals;
    }
    state.phase = "done";
    state.updatedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
    if (serverFiltered() && !state.languages.length) loadLanguages();
  } catch (error) {
    if (mine !== run) return;
    state.phase = "error";
    state.error = error.message;
  }
  state.refreshing = false;
  render();
  setTimeout(maybeLoadMore, 300);
}

const MORE_LANGUAGES = 6;
// Selenium sees at most 30 streams per language page. Load the next untouched
// language pages and merge them, so "Load more" widens the list without
// restarting the category load.
async function loadMore() {
  if (!canLoadMore()) return;
  if (!state.languages.length) await loadLanguages();
  const batch = state.languages.filter((code) => !state.loadedLanguages.has(code)).slice(0, MORE_LANGUAGES);
  if (!batch.length) {
    render();
    return;
  }

  const mine = ++moreRun;
  const baseRun = run;
  state.phase = "loading";
  state.refreshing = true;
  state.error = "";
  state.found = state.streams.size;
  render();
  try {
    const page = await api(`/api/streams?game_id=${state.game.id}&lang=${encodeURIComponent(batch.join(","))}`);
    if (mine !== moreRun || baseRun !== run) return;
    addStreams(state.streams, page.streams);
    for (const code of batch) state.loadedLanguages.add(code);
    const counts = new Map();
    for (const stream of page.streams) {
      const code = stream.language || "unknown";
      counts.set(code, (counts.get(code) ?? 0) + 1);
    }
    for (const [code, count] of counts) state.languageFacets.set(code, Math.max(state.languageFacets.get(code) ?? 0, count));
    state.source = page.source ?? "selenium";
    state.perLanguageLimit = page.perLanguageLimit ?? state.perLanguageLimit;
    state.complete = false;
    state.phase = "done";
    state.updatedAt = new Date().toLocaleTimeString([], { hour: "2-digit", minute: "2-digit" });
  } catch (error) {
    if (mine !== moreRun || baseRun !== run) return;
    state.phase = "error";
    state.error = error.message;
  }
  state.refreshing = false;
  state.found = state.streams.size;
  render();
  // If the sentinel is still on screen, keep filling the viewport.
  setTimeout(maybeLoadMore, 300);
}

function canLoadMore() {
  return Boolean(state.game)
    && serverFiltered()
    && !state.langs.size
    && state.streams.size > 0
    && state.phase !== "loading"
    && state.phase !== "error"
    && state.loadedLanguages.size < (state.languages.length || 34);
}

function updateMore() {
  const visible = Boolean(state.game) && serverFiltered() && state.streams.size > 0 && state.phase !== "error";
  el.more.hidden = !visible;
  if (!visible) return;
  if (state.phase === "loading") {
    setText(el.moreStatus, "Loading more streamers…");
  } else if (state.langs.size) {
    const picked = [...state.langs].map(languageName).join(", ");
    setText(
      el.moreStatus,
      `No deeper pages for ${picked}; Twitch returns up to 100 channels per language. Clear the language filter to load more languages.`,
    );
  } else if (state.loadedLanguages.size >= (state.languages.length || 34)) {
    setText(el.moreStatus, `All ${state.languages.length || 34} language pages loaded. Each page is capped at 100 channels.`);
  } else {
    setText(el.moreStatus, "Scroll to load more streamers");
  }
}

function maybeLoadMore() {
  if (!canLoadMore()) return;
  if (el.more.getBoundingClientRect().top > window.innerHeight + 300) return;
  loadMore();
}

if ("IntersectionObserver" in window) {
  const moreObserver = new IntersectionObserver(
    (entries) => {
      if (entries.some((entry) => entry.isIntersecting) && canLoadMore()) loadMore();
    },
    { rootMargin: "400px 0px" },
  );
  moreObserver.observe(el.more);
}

let moreScrollTimer = 0;
window.addEventListener(
  "scroll",
  () => {
    if (moreScrollTimer) return;
    moreScrollTimer = setTimeout(() => {
      moreScrollTimer = 0;
      maybeLoadMore();
    }, 150);
  },
  { passive: true },
);

// ---- Rendering ----

let timer = 0;
// Rebuilding thousands of rows after every page would stall the tab, so loading redraws twice a second at most.
function schedule() {
  if (!timer) timer = setTimeout(render, 500);
}

function render() {
  clearTimeout(timer);
  timer = 0;
  const all = [...state.streams.values()];
  const { shown, counts, totals } = applyFilters(all, state);
  sortStreams(shown, state.sort, state.dir);
  const loading = state.phase === "loading";
  const note = notice(all, shown);
  const name = state.game?.name;

  setText(el.title, name ? `${name}, live now` : "Live Twitch streamers");
  document.title = name ? `${name}, live Twitch streamers` : "Live Twitch streamers by category";
  renderChips(counts, state.languageFacets.size ? state.languageFacets : totals);
  renderSummary(all, shown, loading, note);
  renderNotice(note);
  renderTable(shown, loading);
  updateMore();
}

function notice(all, shown) {
  const { game, phase } = state;
  if (!game) {
    return { head: "No category selected.", body: "Pick one to list everyone who is live in it.", action: "choose", label: "Choose a category", primary: true };
  }
  if (phase === "error") {
    const kept = all.length ? ` The ${number.format(all.length)} streamers already loaded are shown below.` : "";
    return { head: "Could not load streamers.", body: state.error + kept, action: "retry", label: "Try again", error: true };
  }
  if (phase === "done" && !all.length) {
    if (state.langs.size) {
      const picked = [...state.langs].map(languageName).join(", ");
      return { head: `Nobody is live in ${game.name} in ${picked}.`, body: "Clear the language filter or try another language.", action: "clear", label: "Clear filters" };
    }
    return { head: `Nobody is live in ${game.name}.`, body: "Streamers appear here as soon as a channel goes live in this category.", action: "retry", label: "Refresh" };
  }
  if (phase === "done" && !shown.length) {
    return { head: "No streamers match these filters.", body: "Lower the minimum viewers or clear the language selection.", action: "clear", label: "Clear filters" };
  }
  if (phase === "done" && serverFiltered() && !state.complete) {
    const cap = state.perLanguageLimit;
    if (state.langs.size) {
      const picked = [...state.langs].map(languageName).join(", ");
      return {
        head: `Showing ${number.format(all.length)} live channels in ${picked}.`,
        body: `Twitch's first page returns up to ${cap} channels per language. Clear the language filter to load more languages, or use the official Twitch API for every streamer.`,
      };
    }
    const totalLanguages = state.languages.length || 34;
    const loaded = state.loadedLanguages.size;
    const canMore = loaded < totalLanguages;
    const head = loaded
      ? `Showing ${number.format(all.length)} live channels. ${loaded} of ${totalLanguages} language pages loaded.`
      : `Showing the top ${number.format(all.length)} live channels.`;
    const body = canMore
      ? `Each language page returns up to ${cap} streams. Load more languages to widen the list; only the official Twitch API can return every streamer.`
      : `All ${totalLanguages} language pages are loaded, but each page is capped at ${cap}. The official Twitch API is required for the complete list.`;
    return { head, body, action: canMore ? "more" : null, label: canMore ? "Load more" : null, primary: canMore };
  }
  return null;
}

function renderSummary(all, shown, loading, note) {
  el.readings.hidden = all.length === 0;
  setText(el.shown, number.format(shown.length));
  setText(el.total, number.format(all.length));
  setText(el.viewers, number.format(shown.reduce((sum, s) => sum + s.viewers, 0)));
  el.updatedReading.hidden = !state.updatedAt;
  setText(el.updated, state.updatedAt);
  setText(el.statusText, loading ? "Loading streamers…" : state.phase === "done" ? `Loaded ${number.format(all.length)} streamers.` : "");
  setText(el.progress, loading && state.found ? ` ${number.format(state.found)} found so far` : "");
  el.refresh.hidden = !state.game || note?.action === "retry";
  el.refresh.setAttribute("aria-busy", String(loading));
  setText(el.refresh, loading ? "Loading…" : "Refresh");
}

let lastNotice = "";
function renderNotice(note) {
  el.notice.hidden = !note;
  const action = note?.action
    ? `<button class="btn${note.primary ? " btn--primary" : ""}" type="button" data-action="${note.action}">${esc(note.label)}</button>`
    : "";
  const html = note
    ? `<p class="notice__head${note.error ? " is-error" : ""}">${esc(note.head)}</p><p class="notice__body">${esc(note.body)}</p>${action}`
    : "";
  if (html !== lastNotice) el.notice.innerHTML = lastNotice = html;
}

let lastChips = "";
function renderChips(counts, totals) {
  // Selected languages lead, then languages from the last full load by count, then the rest alphabetically.
  // A language with nobody in range stays, dimmed.
  const weight = (code) => (state.langs.has(code) ? (counts.get(code) ?? 0) : (totals.get(code) ?? 0));
  const codes = [...new Set([...state.languages, ...totals.keys(), ...state.langs])].sort(
    (a, b) =>
      Number(state.langs.has(b)) - Number(state.langs.has(a)) ||
      weight(b) - weight(a) ||
      languageName(a).localeCompare(languageName(b)),
  );
  const picked = [...state.langs].map(languageName);
  setText(el.langsSummary, picked.length === 0 ? "Any" : picked.length <= 2 ? picked.join(", ") : `${picked.length} languages`);
  setText(el.langsHelp, codes.length ? "None selected shows every language." : "Languages appear once a category is loaded.");
  const html = codes
    .map((code) => {
      const id = `lang-${esc(code)}`;
      const checked = state.langs.has(code);
      const n = serverFiltered() && !checked ? (totals.get(code) ?? 0) : (counts.get(code) ?? 0);
      return `<span class="chip"${n === 0 && !checked ? " data-empty" : ""}><input type="checkbox" id="${id}" value="${esc(code)}"${checked ? " checked" : ""}><label for="${id}">${esc(languageName(code))} <span class="num">${number.format(n)}</span></label></span>`;
    })
    .join("");
  if (html === lastChips) return;
  lastChips = html;
  const focused = el.chips.contains(document.activeElement) ? document.activeElement.id : "";
  el.chips.innerHTML = html;
  if (focused) $(focused)?.focus();
}

const SKELETON = `<tr class="skeleton">${'<td><span class="ghost"></span></td>'.repeat(6)}</tr>`.repeat(8);

function renderTable(shown, loading) {
  const skeleton = loading && shown.length === 0;
  el.table.hidden = !skeleton && shown.length === 0;
  el.table.setAttribute("aria-busy", String(loading));
  el.table.toggleAttribute("data-stale", loading && state.refreshing);
  for (const th of el.table.tHead.rows[0].cells) {
    if (th.dataset.sort) th.setAttribute("aria-sort", th.dataset.sort === state.sort ? (state.dir === "asc" ? "ascending" : "descending") : "none");
  }
  const now = Date.now();
  el.rows.innerHTML = skeleton
    ? SKELETON
    : shown
        .map(
          (s) =>
            `<tr><td class="person" title="${esc(s.name)}"><a href="https://www.twitch.tv/${encodeURIComponent(s.login)}" target="_blank" rel="noopener noreferrer">${esc(s.name)}</a></td><td class="num viewers">${number.format(s.viewers)}</td><td class="muted">${esc(languageName(s.language))}</td><td class="telegram${s.telegram ? "" : " muted"}">${s.telegram ? `<a href="${esc(s.telegram)}" target="_blank" rel="noopener noreferrer">${esc(telegramLabel(s.telegram))}</a>` : "—"}</td><td class="num muted">${formatDuration(now - Date.parse(s.startedAt))}</td><td class="title" title="${esc(s.title)}">${esc(s.title)}</td></tr>`,
        )
        .join("");
}

// ---- Filters, sorting and actions ----

function validateViewers() {
  const bad = state.min !== null && state.max !== null && state.min > state.max;
  el.min.setAttribute("aria-invalid", String(bad));
  el.max.setAttribute("aria-invalid", String(bad));
  el.viewersHelp.toggleAttribute("data-error", bad);
  setText(el.viewersHelp, bad ? "Min is above max, so nothing can match. Lower min or raise max." : "");
}

const readBound = (input) => (Number.isFinite(input.valueAsNumber) ? Math.max(0, Math.floor(input.valueAsNumber)) : null);
let viewersTimer = 0;
function onViewers() {
  clearTimeout(viewersTimer);
  viewersTimer = setTimeout(() => {
    state.min = readBound(el.min);
    state.max = readBound(el.max);
    validateViewers();
    writeUrl();
    render();
  }, 150);
}
el.min.addEventListener("input", onViewers);
el.max.addEventListener("input", onViewers);

let langsTimer = 0;
el.chips.addEventListener("change", (event) => {
  const { value, checked } = event.target;
  if (checked) state.langs.add(value);
  else state.langs.delete(value);
  writeUrl();
  clearTimeout(langsTimer);
  langsTimer = setTimeout(() => {
    if (serverFiltered()) load();
    else render();
  }, 150);
});

// The language menu closes on an outside click and on Escape, like the category list.
document.addEventListener("click", (event) => {
  if (el.langs.open && !el.langs.contains(event.target)) el.langs.open = false;
});
el.langs.addEventListener("keydown", (event) => {
  if (event.key === "Escape" && el.langs.open) {
    el.langs.open = false;
    el.langs.querySelector("summary").focus();
  }
});

el.table.tHead.addEventListener("click", (event) => {
  const key = event.target.closest("th[data-sort]")?.dataset.sort;
  if (!key) return;
  if (state.sort === key) state.dir = state.dir === "asc" ? "desc" : "asc";
  else {
    state.sort = key;
    state.dir = DEFAULT_DIR[key];
  }
  writeUrl();
  render();
});

el.refresh.addEventListener("click", () => {
  if (state.phase !== "loading") load();
});

el.notice.addEventListener("click", (event) => {
  const action = event.target.closest("[data-action]")?.dataset.action;
  if (action === "choose") el.category.focus();
  else if (action === "retry") load();
  else if (action === "more") loadMore();
  else if (action === "clear") {
    state.min = state.max = null;
    state.langs.clear();
    el.min.value = el.max.value = "";
    validateViewers();
    writeUrl();
    if (serverFiltered()) load();
    else render();
  }
});

// ---- Category picker (a combobox: arrows move, Enter picks, Escape closes) ----

const box = { items: [], active: -1, seq: 0, top: null, timer: 0 };

function showPopup(html, { items = [], note = "" } = {}) {
  box.items = items;
  box.active = -1;
  setText(el.popupNote, note);
  el.popupNote.hidden = !note;
  el.options.innerHTML = html;
  el.popup.hidden = false;
  el.category.setAttribute("aria-expanded", "true");
  el.category.removeAttribute("aria-activedescendant");
}

function closePopup() {
  box.seq++; // drop any search still in flight
  el.popup.hidden = true;
  el.category.setAttribute("aria-expanded", "false");
  el.category.removeAttribute("aria-activedescendant");
}

function setActive(index) {
  box.active = index;
  el.options.querySelectorAll('[role="option"]').forEach((option, i) => {
    option.setAttribute("aria-selected", String(i === index));
    if (i === index) option.scrollIntoView({ block: "nearest" });
  });
  el.category.setAttribute("aria-activedescendant", `cat-${index}`);
}

const message = (text, error = false) => `<li role="presentation" class="message${error ? " is-error" : ""}">${esc(text)}</li>`;

async function search(query) {
  const mine = ++box.seq;
  const note = query ? "" : "Top categories right now";
  showPopup('<li role="presentation" class="ghost-row skeleton"><span class="ghost"></span></li>'.repeat(4), { note });
  try {
    const items = query ? await api(`/api/categories?q=${encodeURIComponent(query)}`) : (box.top ??= await api("/api/categories"));
    if (mine !== box.seq) return;
    if (!items.length) return showPopup(message(`No category matches "${query}". Check the spelling or type fewer letters.`));
    showPopup(items.map((c, i) => `<li role="option" id="cat-${i}" aria-selected="false">${esc(c.name)}</li>`).join(""), { items, note });
  } catch (error) {
    if (mine === box.seq) showPopup(message(`Category search failed. ${error.message} Type again to retry.`, true));
  }
}

function choose(category) {
  closePopup();
  state.game = { id: category.id, name: category.name };
  el.category.value = category.name;
  writeUrl();
  load();
}

el.category.addEventListener("focus", () => {
  el.category.select();
  search(el.category.value === state.game?.name ? "" : el.category.value.trim());
});
el.category.addEventListener("input", () => {
  clearTimeout(box.timer);
  box.timer = setTimeout(() => search(el.category.value.trim()), 250);
});
el.category.addEventListener("blur", () => {
  clearTimeout(box.timer);
  closePopup();
  el.category.value = state.game?.name ?? "";
});
el.category.addEventListener("keydown", (event) => {
  const open = !el.popup.hidden;
  if (event.key === "ArrowDown" || event.key === "ArrowUp") {
    event.preventDefault();
    if (!open) return search(el.category.value.trim());
    const n = box.items.length;
    if (!n) return;
    const step = event.key === "ArrowDown" ? 1 : -1;
    setActive(box.active < 0 ? (step > 0 ? 0 : n - 1) : (box.active + step + n) % n);
  } else if (event.key === "Enter" && open && box.items.length) {
    event.preventDefault();
    choose(box.items[Math.max(box.active, 0)]);
  } else if (event.key === "Escape" && open) {
    event.preventDefault();
    closePopup();
  }
});
// Keep focus in the field while an option is pressed, so the blur handler does not close the list first.
el.popup.addEventListener("mousedown", (event) => event.preventDefault());
el.options.addEventListener("click", (event) => {
  const option = event.target.closest('[role="option"]');
  if (option) choose(box.items[Number(option.id.slice(4))]);
});

// ---- Start ----

readUrl();
el.category.value = state.game?.name ?? "";
el.min.value = state.min ?? "";
el.max.value = state.max ?? "";
validateViewers();
if (state.game) load();
else render();
