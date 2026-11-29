"""Twitch live-channel data for the Python sidecar.

Selenium opens the public category directory. The rendered card grid exposes
the first page of live channels, and Chrome's performance log gives us the
GraphQL payload behind it (exact viewer counts, broadcaster ids, tags). Twitch
rejects directory cursor pagination with IntegrityCheckFailed, so this yields
the first page only; `complete` says whether Twitch reported another page.
"""

from __future__ import annotations

import json
import logging
import os
import threading
import time
import urllib.error
import urllib.request
from datetime import datetime, timezone
from urllib.parse import quote

from selenium import webdriver
from selenium.common.exceptions import TimeoutException, WebDriverException
from selenium.webdriver.chrome.options import Options
from selenium.webdriver.common.by import By
from selenium.webdriver.support import expected_conditions as EC
from selenium.webdriver.support.ui import WebDriverWait

GQL_URL = "https://gql.twitch.tv/gql"
PUBLIC_CLIENT_ID = "kimne78kx3ncx6brgo4mv6wki5h1ko"
CATEGORY_URL = "https://www.twitch.tv/directory/category/{slug}"
SEARCH_HASH = "f6c2575aee4418e8a616e03364d8bcdbf0b10a5c87b59f523569dacc963e8da5"
STREAMS_QUERY = """
query($slug: String!, $first: Int!, $languages: [Language!]!) {
  game(slug: $slug) {
    streams(first: $first, options: { sort: VIEWER_COUNT, broadcasterLanguages: $languages }) {
      edges {
        node {
          id
          title
          viewersCount
          language
          previewImageURL
          broadcaster { id login displayName }
          game { id name displayName }
          freeformTags { name }
        }
      }
      pageInfo { hasNextPage }
    }
  }
}
"""
GQL_PAGE_SIZE = 100

PAGE_WAIT_SECONDS = 25
CACHE_TTL_SECONDS = int(os.environ.get("CACHE_TTL_SECONDS", "45"))
log = logging.getLogger(__name__)


# Twitch's category-page checkbox labels, keyed by the code the dashboard uses.
LANGUAGE_LABELS = {
    "en": "English",
    "id": "Bahasa Indonesia",
    "ca": "Català",
    "da": "Dansk",
    "de": "Deutsch",
    "es": "Español",
    "fr": "Français",
    "it": "Italiano",
    "hu": "Magyar",
    "nl": "Nederlands",
    "no": "Norsk",
    "pl": "Polski",
    "pt": "Português",
    "ro": "Română",
    "sk": "Slovenčina",
    "fi": "Suomi",
    "sv": "Svenska",
    "tl": "Tagalog",
    "vi": "Tiếng Việt",
    "tr": "Türkçe",
    "cs": "Čeština",
    "el": "Ελληνικά",
    "bg": "Български",
    "ru": "Русский",
    "uk": "Українська",
    "ar": "العربية",
    "ms": "بهاس ملايو",
    "hi": "मानक हिन्दी",
    "th": "ภาษาไทย",
    "zh": "中文",
    "ja": "日本語",
    "ko": "한국어",
    "asl": "American Sign Language",
    "other": "Other",
}

# Freeform tags use localized names as well as English aliases.
LANGUAGE_ALIASES = {
    "german": "de",
    "spanish": "es",
    "espanol": "es",
    "french": "fr",
    "francais": "fr",
    "portuguese": "pt",
    "portugues": "pt",
    "italian": "it",
    "polish": "pl",
    "russian": "ru",
    "japanese": "ja",
    "korean": "ko",
    "chinese": "zh",
    "turkish": "tr",
    "arabic": "ar",
    "dutch": "nl",
    "swedish": "sv",
    "finnish": "fi",
    "danish": "da",
    "norwegian": "no",
    "czech": "cs",
    "hungarian": "hu",
    "romanian": "ro",
    "ukrainian": "uk",
    "thai": "th",
    "vietnamese": "vi",
    "indonesian": "id",
    "catalan": "ca",
    "slovak": "sk",
    "tagalog": "tl",
    "filipino": "tl",
    "greek": "el",
    "bulgarian": "bg",
    "malay": "ms",
    "hindi": "hi",
    "asl": "asl",
    "other": "other",
}

LANGUAGE_NAMES = {label.lower(): code for code, label in LANGUAGE_LABELS.items()}
LANGUAGE_NAMES.update(LANGUAGE_ALIASES)


class TwitchError(Exception):
    def __init__(self, status: int, message: str):
        super().__init__(message)
        self.status = status


def _now_iso() -> str:
    return datetime.now(timezone.utc).isoformat(timespec="seconds").replace("+00:00", "Z")


def _post_gql(payload: dict) -> dict:
    request = urllib.request.Request(
        GQL_URL,
        data=json.dumps(payload).encode("utf-8"),
        headers={
            "Client-ID": PUBLIC_CLIENT_ID,
            "Content-Type": "application/json",
            "User-Agent": "twitch-sidecar/1.0",
        },
        method="POST",
    )
    try:
        with urllib.request.urlopen(request, timeout=15) as response:
            return json.loads(response.read().decode("utf-8"))
    except (urllib.error.URLError, TimeoutError, json.JSONDecodeError) as error:
        raise TwitchError(502, f"Twitch GraphQL lookup failed: {error}") from error


def _gql_message(body: dict) -> str:
    errors = body.get("errors") or []
    if errors and isinstance(errors[0], dict):
        return str(errors[0].get("message") or "Twitch GraphQL error")
    return "Twitch GraphQL error"


def resolve_category(game_id: str) -> dict:
    body = _post_gql(
        {
            "query": "query($id:ID!){game(id:$id){id name slug displayName}}",
            "variables": {"id": game_id},
        }
    )
    game = (body.get("data") or {}).get("game")
    if not game:
        raise TwitchError(404, f"Unknown Twitch category id {game_id}.")
    return {
        "id": str(game["id"]),
        "name": game.get("displayName") or game.get("name") or game_id,
        "slug": game.get("slug") or game.get("name") or game_id,
    }


def search_categories(query: str) -> list[dict]:
    if query:
        body = _post_gql(
            {
                "operationName": "SearchResultsPage_SearchResults",
                "variables": {"query": query, "includeIsDJ": True},
                "extensions": {"persistedQuery": {"version": 1, "sha256Hash": SEARCH_HASH}},
            }
        )
        games = ((((body.get("data") or {}).get("searchFor") or {}).get("games") or {}).get("edges")) or []
        categories = []
        for edge in games:
            item = (edge or {}).get("item") or {}
            if item.get("id") and item.get("name"):
                categories.append(
                    {
                        "id": str(item["id"]),
                        "name": item.get("displayName") or item["name"],
                        "slug": item.get("slug"),
                    }
                )
        if categories:
            return categories[:20]
        raise TwitchError(502, _gql_message(body))

    body = _post_gql(
        {
            "query": "query{games(first:30,options:{sort:VIEWER_COUNT}){edges{node{id name slug displayName viewersCount}}}}"
        }
    )
    if body.get("errors"):
        raise TwitchError(502, _gql_message(body))
    edges = (((body.get("data") or {}).get("games") or {}).get("edges")) or []
    return [
        {
            "id": str(edge["node"]["id"]),
            "name": edge["node"].get("displayName") or edge["node"].get("name"),
            "slug": edge["node"].get("slug"),
        }
        for edge in edges
        if edge.get("node", {}).get("id")
    ]


def language_from_tags(tags: list[str]) -> str | None:
    for tag in tags:
        code = LANGUAGE_NAMES.get(tag.strip().lower())
        if code:
            return code
    return None


def _stream_connections(payload) -> list[dict]:
    entries = payload if isinstance(payload, list) else [payload]
    connections = []
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        game = (entry.get("data") or {}).get("game") or {}
        connection = game.get("streams")
        if isinstance(connection, dict):
            connections.append(connection)
    return connections


def _directory_connection(payload) -> dict | None:
    entries = payload if isinstance(payload, list) else [payload]
    for entry in entries:
        if not isinstance(entry, dict):
            continue
        if (entry.get("extensions") or {}).get("operationName") != "DirectoryPage_Game":
            continue
        game = (entry.get("data") or {}).get("game") or {}
        connection = game.get("streams")
        if isinstance(connection, dict):
            return connection
    return None


def parse_streams(payload) -> tuple[list[dict], dict]:
    connection = _directory_connection(payload)
    if connection is None:
        # Older bundles may omit operationName. Fall back to the connection with
        # the most edges; an empty category keeps the first connection with pageInfo.
        connections = _stream_connections(payload)
        if not connections:
            return [], {}
        connection = max(connections, key=lambda item: len(item.get("edges") or []))
        if not (connection.get("edges") or []):
            connection = next((item for item in connections if item.get("pageInfo")), connection)
    edges = connection.get("edges") or []

    streams: dict[str, dict] = {}
    for edge in edges:
        node = (edge or {}).get("node") or {}
        broadcaster = node.get("broadcaster") or {}
        login = broadcaster.get("login")
        if not login:
            continue
        tags = [tag.get("name") for tag in (node.get("freeformTags") or []) if tag.get("name")]
        game = node.get("game") or {}
        language = str(node.get("language") or "").lower() or language_from_tags(tags)
        streams[login] = {
            "id": str(broadcaster.get("id") or login),
            "login": login,
            "name": broadcaster.get("displayName") or login,
            "viewers": int(node.get("viewersCount") or 0),
            "language": language,
            "title": node.get("title") or "",
            "startedAt": None,
            "category": game.get("displayName") or game.get("name"),
            "categoryId": str(game["id"]) if game.get("id") else None,
            "tags": tags,
            "thumbnail": node.get("previewImageURL"),
        }
    return sorted(streams.values(), key=lambda stream: stream["viewers"], reverse=True), connection.get("pageInfo") or {}


class SeleniumScraper:
    def __init__(self, ttl: int = CACHE_TTL_SECONDS):
        self._lock = threading.Lock()
        self._driver = None
        self._cache: dict[str, dict] = {}
        self._language_cache: dict[tuple[str, str], dict] = {}
        self._ttl = ttl

    def _create_driver(self):
        options = Options()
        options.add_argument("--headless=new")
        options.add_argument("--disable-gpu")
        options.add_argument("--window-size=1440,1200")
        options.add_argument("--disable-blink-features=AutomationControlled")
        options.add_argument("--lang=en-US")
        options.add_experimental_option("excludeSwitches", ["enable-automation"])
        options.add_experimental_option("useAutomationExtension", False)
        options.set_capability("goog:loggingPrefs", {"performance": "ALL"})
        options.page_load_strategy = "eager"
        driver = webdriver.Chrome(options=options)
        driver.set_page_load_timeout(25)
        return driver

    def _reset(self):
        if self._driver is not None:
            try:
                self._driver.quit()
            except Exception:
                pass
            self._driver = None

    def close(self):
        with self._lock:
            self._reset()

    def warmup(self):
        """Start Chrome before the first API request so the session is reused."""
        with self._lock:
            if self._driver is not None:
                return
            driver = self._create_driver()
            try:
                driver.get("https://www.twitch.tv/")
            except TimeoutException:
                pass
            self._driver = driver

    def driver_ready(self) -> bool:
        return self._driver is not None

    def cache_size(self) -> int:
        return len(self._cache) + len(self._language_cache)

    @staticmethod
    def _click(driver, element):
        try:
            element.click()
        except Exception:
            driver.execute_script("arguments[0].click()", element)

    def _open_category(self, driver, slug: str) -> float:
        try:
            driver.get_log("performance")  # drain the previous navigation
        except Exception:
            pass
        try:
            # Twitch persists the category language filter here. Clearing it
            # before navigation makes each scrape start from an unfiltered page.
            driver.execute_script("localStorage.removeItem('languageDirectoryFilters')")
        except WebDriverException:
            pass
        started = time.time() * 1000 - 500
        try:
            driver.get(CATEGORY_URL.format(slug=quote(slug, safe="")))
        except TimeoutException:
            pass  # eager load can time out on ads; the directory may still be rendering
        return started

    def _language_button(self, driver):
        try:
            return WebDriverWait(driver, 20).until(
                EC.presence_of_element_located((By.XPATH, "//button[starts-with(normalize-space(.), 'Language')]"))
            )
        except TimeoutException as error:
            raise TwitchError(502, "Twitch did not show the language filter button.") from error

    def _language_filter_active(self, driver) -> bool:
        button = self._language_button(driver)
        # The label gains a count ("Language1") once a filter is applied.
        return " ".join((button.text or "").split()) != "Language"

    def _wait_ready(self, driver):
        try:
            WebDriverWait(driver, 18).until(
                EC.presence_of_element_located((By.CSS_SELECTOR, '[data-a-target="preview-card-image-link"]'))
            )
        except TimeoutException:
            # Empty categories have no cards; the filter control is still a load signal.
            self._language_button(driver)
        # Let React apply a persisted language filter before opening its panel.
        time.sleep(0.5)

    def _open_language_panel(self, driver):
        button = self._language_button(driver)
        self._click(driver, button)

    def _clear_languages(self, driver):
        try:
            clear = WebDriverWait(driver, 3).until(
                EC.element_to_be_clickable(
                    (By.XPATH, "//*[self::button or self::a][normalize-space(.)='Clear all']")
                )
            )
        except TimeoutException:
            return
        self._click(driver, clear)
        try:
            WebDriverWait(driver, 10).until(
                lambda d: " ".join(
                    (d.find_element(By.XPATH, "//button[starts-with(normalize-space(.), 'Language')]").text or "").split()
                )
                == "Language"
            )
        except TimeoutException:
            # The count can lag behind the cleared result; the checkbox check below
            # still prevents clicking an already-selected language off.
            time.sleep(0.6)

    def _click_language(self, driver, label: str):
        selector = (By.XPATH, f"//label[normalize-space(.)='{label}']")
        try:
            option = WebDriverWait(driver, 5).until(EC.element_to_be_clickable(selector))
        except TimeoutException:
            self._open_language_panel(driver)
            try:
                option = WebDriverWait(driver, 10).until(EC.element_to_be_clickable(selector))
            except TimeoutException as error:
                raise TwitchError(502, f"Twitch did not show the {label} language checkbox.") from error

        checkbox_id = option.get_attribute("for")
        for _ in range(2):
            self._click(driver, option)
            if not checkbox_id:
                return
            try:
                WebDriverWait(driver, 2).until(
                    lambda d: d.find_element(By.ID, checkbox_id).is_selected()
                )
                return
            except TimeoutException:
                continue
        raise TwitchError(502, f"Twitch did not select the {label} language checkbox.")

    @staticmethod
    def _request_languages(post_data: str | None) -> set[str]:
        if not post_data:
            return set()
        try:
            payload = json.loads(post_data)
        except json.JSONDecodeError:
            return set()
        entries = payload if isinstance(payload, list) else [payload]
        languages: set[str] = set()
        for entry in entries:
            if not isinstance(entry, dict):
                continue
            options = (entry.get("variables") or {}).get("options") or {}
            for language in options.get("broadcasterLanguages") or []:
                languages.add(str(language).upper())
        return languages

    def _wait_for_payload(
        self,
        driver,
        created_after: float,
        expected_languages: set[str] | None = None,
        require_one_language: bool = False,
    ):
        seen: set[str] = set()
        seen_requests: set[frozenset[str]] = set()
        seen_directory: set[frozenset[str]] = set()
        request_languages: dict[str, set[str]] = {}
        deadline = time.monotonic() + PAGE_WAIT_SECONDS
        while time.monotonic() < deadline:
            try:
                entries = driver.get_log("performance")
            except WebDriverException as error:
                raise TwitchError(502, f"Chrome stopped while loading Twitch: {error}") from error
            for entry in entries:
                if float(entry.get("timestamp") or 0) < created_after:
                    continue
                try:
                    message = json.loads(entry["message"])["message"]
                except (KeyError, TypeError, json.JSONDecodeError):
                    continue
                method = message.get("method")
                params = message.get("params") or {}
                if method == "Network.requestWillBeSent":
                    request_id = params.get("requestId")
                    post_data = (params.get("request") or {}).get("postData")
                    if request_id and post_data:
                        languages = self._request_languages(post_data)
                        request_languages[request_id] = languages
                        seen_requests.add(frozenset(languages))
                    continue
                if method != "Network.responseReceived":
                    continue
                response = params.get("response") or {}
                if response.get("status") != 200 or "gql.twitch.tv/gql" not in (response.get("url") or ""):
                    continue
                request_id = params.get("requestId")
                if not request_id or request_id in seen:
                    continue
                if expected_languages is not None or require_one_language:
                    actual = request_languages.get(request_id)
                    if actual is None:
                        continue  # request body has not appeared yet; retry next poll
                    if expected_languages is not None and actual != expected_languages:
                        seen.add(request_id)
                        continue
                    if require_one_language and len(actual) != 1:
                        seen.add(request_id)
                        continue
                try:
                    body = driver.execute_cdp_cmd("Network.getResponseBody", {"requestId": request_id})
                    payload = json.loads(body.get("body") or "")
                except Exception:
                    # The body may not be available until loadingFinished; retry next poll.
                    continue
                seen.add(request_id)
                if _directory_connection(payload) is not None:
                    seen_directory.add(frozenset(request_languages.get(request_id, set())))
                    _, page_info = parse_streams(payload)
                    return payload, page_info
            time.sleep(0.4)
        log.warning(
            "Directory wait timed out (expected=%s, one_language=%s). GQL language requests: %s. Directory responses: %s.",
            sorted(expected_languages) if expected_languages is not None else None,
            require_one_language,
            [sorted(item) for item in seen_requests],
            [sorted(item) for item in seen_directory],
        )
        return None, {}

    def _result(
        self,
        streams: list[dict],
        page_info: dict,
        note: str,
        source: str = "selenium",
        per_language_limit: int = 30,
    ) -> dict:
        return {
            "streams": streams,
            "pageInfo": page_info,
            "complete": not bool(page_info.get("hasNextPage", True)),
            "source": source,
            "perLanguageLimit": per_language_limit,
            "fetchedAt": _now_iso(),
            "note": note,
            "cachedAt": time.monotonic(),
            "cached": False,
        }

    def _run_with_retry(self, operation):
        last_error = ""
        for attempt in range(2):
            try:
                if self._driver is None:
                    self._driver = self._create_driver()
                return operation(self._driver)
            except TwitchError:
                raise
            except Exception as error:
                last_error = str(error)
                self._reset()
                if attempt == 1:
                    break
                time.sleep(0.5)
        raise TwitchError(502, f"Could not scrape Twitch: {last_error or 'unknown error'}")

    def _fetch_gql(self, slug: str, code: str | None = None) -> dict:
        languages = [code.upper()] if code else []
        body = _post_gql(
            {
                "query": STREAMS_QUERY,
                "variables": {"slug": slug, "first": GQL_PAGE_SIZE, "languages": languages},
            }
        )
        game = (body.get("data") or {}).get("game")
        if not game:
            raise TwitchError(502, _gql_message(body))
        streams, page_info = parse_streams(body)
        if code:
            label = LANGUAGE_LABELS[code]
            for stream in streams:
                stream["language"] = code
            result = self._result(
                streams,
                page_info,
                f"Twitch GraphQL {label} filter; first {GQL_PAGE_SIZE} channels.",
                source="graphql",
                per_language_limit=GQL_PAGE_SIZE,
            )
            self._language_cache[(slug, code)] = result
        else:
            result = self._result(
                streams,
                page_info,
                f"Twitch GraphQL category first page; up to {GQL_PAGE_SIZE} channels.",
                source="graphql",
                per_language_limit=GQL_PAGE_SIZE,
            )
            self._cache[slug] = result
        return {**result, "streams": list(streams)}

    def _fetch_unfiltered(self, slug: str) -> dict:
        def operation(driver):
            started = self._open_category(driver, slug)
            self._wait_ready(driver)
            if self._language_filter_active(driver):
                self._open_language_panel(driver)
                cleared = time.time() * 1000 - 500
                self._clear_languages(driver)
                payload, page_info = self._wait_for_payload(driver, cleared, set())
            else:
                payload, page_info = self._wait_for_payload(driver, started)
            if payload is None:
                raise TwitchError(502, "Twitch did not return its directory payload before the timeout.")
            streams, page_info = parse_streams(payload)
            result = self._result(
                streams,
                page_info,
                "Selenium read of Twitch's public directory. Twitch renders the first 30 live "
                "channels and rejects deeper cursor pagination, so this is not a full listing.",
            )
            self._cache[slug] = result
            return {**result, "streams": list(streams)}

        return self._run_with_retry(operation)

    def _fetch_language(self, slug: str, code: str) -> dict:
        label = LANGUAGE_LABELS[code]

        def operation(driver):
            self._open_category(driver, slug)
            self._wait_ready(driver)
            active = self._language_filter_active(driver)
            self._open_language_panel(driver)
            if active:
                cleared = time.time() * 1000 - 500
                self._clear_languages(driver)
                # Wait for the unfiltered result before selecting the next
                # language; clicking while that request is in flight can be
                # swallowed by the panel's re-render.
                if self._wait_for_payload(driver, cleared, set())[0] is None:
                    raise TwitchError(502, "Twitch did not clear the previous language filter.")
            started = time.time() * 1000 - 500
            self._click_language(driver, label)
            # The click is the source of truth; Twitch's enum spelling differs
            # for a few languages, so accept whichever single filter it applied.
            payload, page_info = self._wait_for_payload(driver, started, require_one_language=True)
            if payload is None:
                raise TwitchError(502, f"Twitch did not return the {label} directory payload before the timeout.")
            streams, page_info = parse_streams(payload)
            # Twitch filtered on the broadcast language, so this is more reliable
            # than inferring it from freeform tags.
            for stream in streams:
                stream["language"] = code
            result = self._result(
                streams,
                page_info,
                f"Selenium read of Twitch's {label} language filter. Twitch renders at most 30 live "
                "channels per language and rejects deeper pagination, so this is not a full listing.",
            )
            self._language_cache[(slug, code)] = result
            return {**result, "streams": list(streams)}

        return self._run_with_retry(operation)

    def fetch(self, slug: str, languages: tuple[str, ...] = ()) -> dict:
        codes = tuple(sorted({code.lower() for code in languages if code}))
        with self._lock:
            if not codes:
                cached = self._cache.get(slug)
                if cached and time.monotonic() - cached["cachedAt"] < self._ttl:
                    return {**cached, "streams": list(cached["streams"]), "cached": True}
                try:
                    return self._fetch_gql(slug)
                except TwitchError as error:
                    log.warning("GraphQL unfiltered %s failed; using Selenium: %s", slug, error)
                    return self._fetch_unfiltered(slug)

            results = []
            for code in codes:
                if code not in LANGUAGE_LABELS:
                    raise TwitchError(400, f"Unsupported language code: {code}.")
                cached = self._language_cache.get((slug, code))
                if cached and time.monotonic() - cached["cachedAt"] < self._ttl:
                    results.append(cached)
                    continue
                try:
                    results.append(self._fetch_gql(slug, code))
                except TwitchError as error:
                    log.warning("GraphQL language %s for %s failed; using Selenium: %s", code, slug, error)
                    results.append(self._fetch_language(slug, code))

            merged: dict[str, dict] = {}
            for result in results:
                for stream in result["streams"]:
                    merged.setdefault(stream["login"], stream)
            streams = sorted(merged.values(), key=lambda stream: stream["viewers"], reverse=True)
            labels = ", ".join(LANGUAGE_LABELS[code] for code in codes)
            source = "graphql" if all(result.get("source") == "graphql" for result in results) else "selenium"
            per_limit = min(result.get("perLanguageLimit", 30) for result in results)
            return {
                "streams": streams,
                "pageInfo": {"hasNextPage": any(result["pageInfo"].get("hasNextPage", True) for result in results)},
                "complete": all(result["complete"] for result in results),
                "source": source,
                "perLanguageLimit": per_limit,
                "fetchedAt": _now_iso(),
                "note": (
                    f"Twitch first page for {labels}; up to {per_limit} channels per language. "
                    "Deeper pagination is not available."
                ),
                "cachedAt": time.monotonic(),
                "cached": False,
            }
