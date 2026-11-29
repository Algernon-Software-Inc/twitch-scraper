"""Local API that mirrors the dashboard's /api/categories and /api/streams.

Run from the repository root:

    python sidecar/app.py

The first stream request starts headless Chrome and takes several seconds;
later requests hit a short-lived cache.
"""

from __future__ import annotations

import atexit
import os
import signal
import sys
import threading

from flask import Flask, jsonify, request
from werkzeug.exceptions import HTTPException

from twitch_data import LANGUAGE_LABELS, SeleniumScraper, TwitchError, resolve_category, search_categories

app = Flask(__name__)
app.json.sort_keys = False
scraper = SeleniumScraper()
atexit.register(scraper.close)


def _warmup():
    try:
        scraper.warmup()
        app.logger.info("Selenium ready")
    except Exception:
        app.logger.exception("Selenium warmup failed")


threading.Thread(target=_warmup, daemon=True, name="selenium-warmup").start()


def _int_arg(name: str) -> int | None:
    raw = request.args.get(name)
    if raw is None or raw == "":
        return None
    try:
        value = int(raw)
    except ValueError as error:
        raise TwitchError(400, f"{name} must be a non-negative integer.") from error
    if value < 0:
        raise TwitchError(400, f"{name} must be a non-negative integer.")
    return value


def _languages() -> set[str]:
    raw = request.args.get("lang") or ""
    return {part.strip().lower() for part in raw.split(",") if part.strip()}


@app.after_request
def _headers(response):
    response.headers["Cache-Control"] = "no-store"
    response.headers["Access-Control-Allow-Origin"] = "*"
    response.headers["Access-Control-Allow-Methods"] = "GET, OPTIONS"
    response.headers["Access-Control-Allow-Headers"] = "Content-Type"
    return response


@app.errorhandler(TwitchError)
def _twitch_error(error: TwitchError):
    app.logger.warning("Twitch error %s: %s", error.status, error)
    return jsonify({"error": str(error)}), error.status


@app.errorhandler(Exception)
def _unexpected(error):
    if isinstance(error, HTTPException):
        return error
    app.logger.exception("Unhandled sidecar error")
    return jsonify({"error": "The sidecar could not load Twitch data."}), 500


@app.get("/health")
def health():
    return jsonify(
        {
            "status": "ok",
            "driverReady": scraper.driver_ready(),
            "cacheEntries": scraper.cache_size(),
        }
    )


@app.get("/api/categories")
def categories():
    query = (request.args.get("q") or "").strip()[:100]
    return jsonify(search_categories(query))


@app.get("/api/languages")
def languages():
    return jsonify([{"code": code, "name": label} for code, label in LANGUAGE_LABELS.items()])


@app.get("/api/streams")
def streams():
    game_id = (request.args.get("game_id") or "").strip()
    slug = (request.args.get("game") or request.args.get("slug") or "").strip()

    if game_id and not game_id.isdigit():
        raise TwitchError(400, "game_id must be a numeric Twitch category id.")
    if not slug:
        if not game_id:
            raise TwitchError(400, "Pass game_id or game (category slug).")
        slug = resolve_category(game_id)["slug"]
    if not slug:
        raise TwitchError(404, "That category has no directory slug.")

    minimum = _int_arg("min")
    maximum = _int_arg("max")
    if minimum is not None and maximum is not None and minimum > maximum:
        raise TwitchError(400, "min must not be greater than max.")
    languages = _languages()
    supported = tuple(sorted(code for code in languages if code in LANGUAGE_LABELS))
    unsupported = languages - set(LANGUAGE_LABELS) - {"unknown"}
    if unsupported:
        raise TwitchError(400, f"Unsupported language code: {', '.join(sorted(unsupported))}.")
    limit = _int_arg("limit")

    data = scraper.fetch(slug, supported)
    matched = [
        stream
        for stream in data["streams"]
        if (minimum is None or stream["viewers"] >= minimum)
        and (maximum is None or stream["viewers"] <= maximum)
        and (not languages or (stream["language"] or "").lower() in languages)
    ]
    filtered = len(matched)
    if limit is not None:
        matched = matched[:limit]

    return jsonify(
        {
            "streams": matched,
            "cursor": None,
            "count": len(matched),
            "source": data.get("source", "selenium"),
            "perLanguageLimit": data.get("perLanguageLimit", 30),
            "complete": bool(data["complete"]) and filtered == len(matched),
            "fetchedAt": data["fetchedAt"],
            "note": data["note"],
        }
    )


if __name__ == "__main__":
    signal.signal(signal.SIGTERM, lambda *_: sys.exit(0))
    app.run(
        host="127.0.0.1",
        port=int(os.environ.get("PORT", "5000")),
        debug=False,
        use_reloader=False,
        threaded=True,
    )
