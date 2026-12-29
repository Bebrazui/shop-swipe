const MAGNIT_SEARCH_URL = "https://magnit.ru/webgate/v2/goods/search";
const DEFAULT_STORE_CODE = "992301";
const SEARCH_LIMIT = 8;
const CACHE_TTL_SECONDS = 7 * 24 * 60 * 60;

function normalizeQuery(q) {
  return String(q || "").trim().toLowerCase().replace(/\s+/g, " ");
}

function extractItems(raw) {
  const out = [];
  for (const entry of raw?.items || []) {
    const priceKop = entry?.price;
    const priceRub = typeof priceKop === "number" ? Math.round(priceKop) / 100 : null;

    const promo = entry?.promotion || {};
    const oldKop = promo?.oldPrice;
    const oldPriceRub = typeof oldKop === "number" ? Math.round(oldKop) / 100 : null;
    const discountPercent = typeof promo?.discountPercent === "number" ? promo.discountPercent : null;

    let imageUrl = null;
    for (const media of entry?.gallery || []) {
      if (media?.type === "IMAGE" && media?.url) {
        imageUrl = media.url;
        break;
      }
    }

    const w = entry?.weighted;
    const weighted = typeof w === "object" && w !== null ? Boolean(w.isWeighted) : Boolean(w);

    out.push({
      id: String(entry?.id || entry?.productId || ""),
      name: entry?.name || "",
      priceRub,
      oldPriceRub,
      discountPercent,
      imageUrl,
      weighted,
    });
  }
  return out;
}

function jsonResponse(body, status = 200, cacheControl = "no-store") {
  return new Response(JSON.stringify(body), {
    status,
    headers: {
      "Content-Type": "application/json; charset=utf-8",
      "Cache-Control": cacheControl,
      "Access-Control-Allow-Origin": "*",
    },
  });
}

export default {
  async fetch(request, env, ctx) {
    const url = new URL(request.url);

    if (url.pathname === "/api/health") {
      return jsonResponse({ ok: true, storeCode: DEFAULT_STORE_CODE });
    }

    if (url.pathname === "/api/search") {
      if (request.method === "OPTIONS") {
        return new Response(null, {
          status: 204,
          headers: {
            "Access-Control-Allow-Origin": "*",
            "Access-Control-Allow-Methods": "GET, OPTIONS",
          },
        });
      }

      const q = normalizeQuery(url.searchParams.get("q") || "");
      const store = (url.searchParams.get("store") || DEFAULT_STORE_CODE).trim() || DEFAULT_STORE_CODE;

      if (q.length < 2 || q.length > 80) {
        return jsonResponse({ error: "Запрос должен быть от 2 до 80 символов" }, 400);
      }
      if (!/^[a-zA-Z0-9]+$/.test(store) || store.length > 16) {
        return jsonResponse({ error: "Некорректный код магазина" }, 400);
      }

      const cache = caches.default;
      const cacheKey = new Request(
        `https://magnit-cache.local/v1/search?store=${encodeURIComponent(store)}&q=${encodeURIComponent(q)}`
      );
      const cached = await cache.match(cacheKey);
      if (cached) {
        const data = await cached.json();
        return jsonResponse({ ...data, cached: true }, 200, "public, max-age=86400");
      }

      try {
        const upstream = await fetch(MAGNIT_SEARCH_URL, {
          method: "POST",
          headers: {
            "accept": "application/json",
            "accept-language": "ru-RU,ru;q=0.9,en-US;q=0.8,en;q=0.7",
            "content-type": "application/json",
            "origin": "https://magnit.ru",
            "referer": "https://magnit.ru/",
            "user-agent":
              "Mozilla/5.0 (Windows NT 10.0; Win64; x64) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36",
            "x-app-version": "2026.12.28-21.57",
            "x-client-name": "magnit",
            "x-device-id": crypto.randomUUID(),
            "x-device-platform": "Web",
            "x-device-tag": "disabled",
            "x-magnit-bff": "1",
            "x-platform-version": "Windows Chrome 159",
          },
          body: JSON.stringify({
            includeAdultGoods: true,
            pagination: { offset: 0, limit: SEARCH_LIMIT },
            sort: { order: "desc", type: "popularity" },
            term: q,
            storeCode: store,
            storeType: "dostavka",
            catalogType: "3",
          }),
        });

        if (!upstream.ok) {
          return jsonResponse({ error: `Магнит ответил HTTP ${upstream.status}` }, 502);
        }

        const raw = await upstream.json();
        const items = extractItems(raw);
        const body = { query: q, storeCode: store, cached: false, items };

        const toCache = new Response(JSON.stringify(body), {
          headers: {
            "Content-Type": "application/json; charset=utf-8",
            "Cache-Control": `public, max-age=${CACHE_TTL_SECONDS}`,
          },
        });
        ctx.waitUntil(cache.put(cacheKey, toCache));

        return jsonResponse(body, 200, "public, max-age=86400");
      } catch (err) {
        return jsonResponse({ error: `Ошибка сети: ${err?.message || "unknown"}` }, 502);
      }
    }

    if (env.ASSETS) {
      return env.ASSETS.fetch(request);
    }
    return new Response("Not found", { status: 404 });
  },
};
