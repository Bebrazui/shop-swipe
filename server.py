import contextlib
import json
import mimetypes
import os
import sqlite3
import sys
import time
import uuid
from http.server import SimpleHTTPRequestHandler, ThreadingHTTPServer
from pathlib import Path
from urllib.parse import parse_qs, urlparse

import requests

BASE_DIR = Path(__file__).resolve().parent
PUBLIC_DIR = BASE_DIR / "public"
DB_PATH = BASE_DIR / "cache.db"

MAGNIT_SEARCH_URL = "https://magnit.ru/webgate/v2/goods/search"
DEFAULT_STORE_CODE = os.environ.get("MAGNIT_STORE_CODE", "992301")
CACHE_TTL_SECONDS = 7 * 24 * 60 * 60
SEARCH_LIMIT = 8
DEVICE_ID = str(uuid.uuid4())

MAGNIT_HEADERS = {
    "accept": "application/json",
    "accept-language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
    "content-type": "application/json",
    "origin": "https://magnit.ru",
    "referer": "https://magnit.ru/",
    "user-agent": (
        "Mozilla/5.0 (Windows NT 10.0; Win64; x64) "
        "AppleWebKit/537.36 (KHTML, like Gecko) "
        "Chrome/131.0.0.0 Safari/537.36"
    ),
    "x-app-version": "2026.12.28-21.57",
    "x-client-name": "magnit",
    "x-device-id": DEVICE_ID,
    "x-device-platform": "Web",
    "x-device-tag": "disabled",
    "x-magnit-bff": "1",
    "x-platform-version": "Windows Chrome 159",
}

mimetypes.add_type("application/manifest+json", ".webmanifest")


def init_db(db_path: Path = DB_PATH) -> None:
    with contextlib.closing(sqlite3.connect(db_path)) as conn:
        with conn:
            conn.execute(
                """
                CREATE TABLE IF NOT EXISTS search_cache (
                    store_code TEXT NOT NULL,
                    query_norm TEXT NOT NULL,
                    payload TEXT NOT NULL,
                    updated_at INTEGER NOT NULL,
                    PRIMARY KEY (store_code, query_norm)
                )
                """
            )


def normalize_query(q: str) -> str:
    return " ".join(q.strip().lower().split())


def extract_items(raw: dict) -> list[dict]:
    items = []
    for entry in raw.get("items") or []:
        price_kop = entry.get("price")
        price_rub = round(price_kop / 100, 2) if isinstance(price_kop, (int, float)) else None

        promo = entry.get("promotion") or {}
        old_kop = promo.get("oldPrice")
        old_price_rub = round(old_kop / 100, 2) if isinstance(old_kop, (int, float)) else None
        discount = promo.get("discountPercent") if isinstance(promo.get("discountPercent"), int) else None

        image_url = None
        for media in entry.get("gallery") or []:
            if media.get("type") == "IMAGE" and media.get("url"):
                image_url = media["url"]
                break

        items.append(
            {
                "id": str(entry.get("id") or entry.get("productId") or ""),
                "name": entry.get("name") or "",
                "priceRub": price_rub,
                "oldPriceRub": old_price_rub,
                "discountPercent": discount,
                "imageUrl": image_url,
                "weighted": bool(
                    entry.get("weighted", {}).get("isWeighted")
                    if isinstance(entry.get("weighted"), dict)
                    else entry.get("weighted")
                ),
            }
        )
    return items


def read_cache(query_norm: str, store_code: str, db_path: Path = DB_PATH, allow_stale: bool = False) -> list[dict] | None:
    now = int(time.time())
    with contextlib.closing(sqlite3.connect(db_path)) as conn:
        row = conn.execute(
            "SELECT payload, updated_at FROM search_cache WHERE store_code = ? AND query_norm = ?",
            (store_code, query_norm),
        ).fetchone()
    if not row:
        return None
    payload, updated_at = row
    if not allow_stale and now - updated_at > CACHE_TTL_SECONDS:
        return None
    return json.loads(payload)


def write_cache(query_norm: str, store_code: str, items: list[dict], db_path: Path = DB_PATH) -> None:
    with contextlib.closing(sqlite3.connect(db_path)) as conn:
        with conn:
            conn.execute(
                """
                INSERT OR REPLACE INTO search_cache (store_code, query_norm, payload, updated_at)
                VALUES (?, ?, ?, ?)
                """,
                (store_code, query_norm, json.dumps(items, ensure_ascii=False), int(time.time())),
            )


def search_magnit(query: str, store_code: str = DEFAULT_STORE_CODE) -> dict:
    query_norm = normalize_query(query)
    if not query_norm:
        raise ValueError("Empty query")

    cached = read_cache(query_norm, store_code)
    if cached is not None:
        return {"query": query_norm, "storeCode": store_code, "cached": True, "items": cached}

    payload = {
        "includeAdultGoods": True,
        "pagination": {"offset": 0, "limit": SEARCH_LIMIT},
        "sort": {"order": "desc", "type": "popularity"},
        "term": query_norm,
        "storeCode": store_code,
        "storeType": "dostavka",
        "catalogType": "3",
    }
    try:
        resp = requests.post(MAGNIT_SEARCH_URL, json=payload, headers=MAGNIT_HEADERS, timeout=12)
        resp.raise_for_status()
        items = extract_items(resp.json())
        write_cache(query_norm, store_code, items)
        return {"query": query_norm, "storeCode": store_code, "cached": False, "items": items}
    except requests.RequestException:
        stale = read_cache(query_norm, store_code, allow_stale=True)
        if stale is not None:
            return {"query": query_norm, "storeCode": store_code, "cached": True, "stale": True, "items": stale}
        raise


class AppHandler(SimpleHTTPRequestHandler):
    def __init__(self, *args, **kwargs):
        super().__init__(*args, directory=str(PUBLIC_DIR), **kwargs)

    def send_json(self, status: int, body: dict, cache_control: str = "no-store") -> None:
        raw = json.dumps(body, ensure_ascii=False).encode("utf-8")
        self.send_response(status)
        self.send_header("Content-Type", "application/json; charset=utf-8")
        self.send_header("Content-Length", str(len(raw)))
        self.send_header("Cache-Control", cache_control)
        self.end_headers()
        self.wfile.write(raw)

    def do_GET(self) -> None:
        parsed = urlparse(self.path)
        if parsed.path == "/api/health":
            self.send_json(200, {"ok": True, "storeCode": DEFAULT_STORE_CODE})
            return

        if parsed.path == "/api/search":
            params = parse_qs(parsed.query)
            q = (params.get("q") or [""])[0]
            store = (params.get("store") or [DEFAULT_STORE_CODE])[0].strip() or DEFAULT_STORE_CODE
            if len(q.strip()) < 2 or len(q.strip()) > 80:
                self.send_json(400, {"error": "Запрос должен быть от 2 до 80 символов"})
                return
            if not store.isalnum() or len(store) > 16:
                self.send_json(400, {"error": "Некорректный код магазина"})
                return
            try:
                result = search_magnit(q, store)
                self.send_json(200, result, cache_control="public, max-age=86400")
            except requests.RequestException as exc:
                self.send_json(502, {"error": f"Не удалось получить данные из Магнита: {exc.__class__.__name__}"})
            return

        # Serve SPA static files
        if parsed.path in ("", "/"):
            self.path = "/index.html"
        super().do_GET()

    def log_message(self, format: str, *args) -> None:
        sys.stdout.write(f"[{self.log_date_time_string()}] {format % args}\n")
        sys.stdout.flush()


def main() -> None:
    host = os.environ.get("HOST", "0.0.0.0")
    port = int(os.environ.get("PORT", "8765"))
    init_db()
    server = ThreadingHTTPServer((host, port), AppHandler)
    print(f"Shopping list server running on http://localhost:{port} (store={DEFAULT_STORE_CODE})", flush=True)
    try:
        server.serve_forever()
    except KeyboardInterrupt:
        pass
    finally:
        server.server_close()


if __name__ == "__main__":
    main()
