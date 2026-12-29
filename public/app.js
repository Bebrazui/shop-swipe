const STORAGE_KEY = "shop_swipe_items_v1";
const PREFS_KEY = "shop_swipe_prefs_v1";
const THEME_KEY = "shop_swipe_theme_v1";
const SEARCH_CACHE_KEY = "shop_swipe_search_cache_v2";
const SEARCH_CACHE_TTL_MS = 7 * 24 * 60 * 60 * 1000;
const SWIPE_MIN_PX = 42;
const SWIPE_RATIO = 0.28;
const SWIPE_MAX_PX = 96;
const SWIPE_FLICK_VELOCITY = 0.45;

const ICONS = {
  check: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 6 9 17l-5-5"/></svg>',
  undo: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 10h11a4 4 0 0 1 0 8h-1"/><path d="m7 6-4 4 4 4"/></svg>',
  trash: '<svg viewBox="0 0 24 24" width="15" height="15" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M3 6h18"/><path d="M8 6V4h8v2"/><path d="m19 6-1 14H6L5 6"/></svg>',
  image: '<svg viewBox="0 0 24 24" width="18" height="18" fill="none" stroke="currentColor" stroke-width="1.75" stroke-linecap="round" stroke-linejoin="round"><rect x="3" y="3" width="18" height="18" rx="2"/><circle cx="9" cy="9" r="1.5"/><path d="m21 15-4.5-4.5L5 21"/></svg>',
  sun: '<svg viewBox="0 0 24 24" width="17" height="17" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round"><circle cx="12" cy="12" r="4"/><path d="M12 2v2M12 20v2M4.93 4.93l1.41 1.41M17.66 17.66l1.41 1.41M2 12h2M20 12h2M4.93 19.07l1.41-1.41M17.66 6.34l1.41-1.41"/></svg>',
  moon: '<svg viewBox="0 0 24 24" width="16" height="16" fill="none" stroke="currentColor" stroke-width="1.85" stroke-linecap="round" stroke-linejoin="round"><path d="M21 12.8A9 9 0 1 1 11.2 3a7 7 0 0 0 9.8 9.8Z"/></svg>',
  listEmpty: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1" fill="currentColor" stroke="none"/></svg>',
  bagEmpty: '<svg viewBox="0 0 24 24" width="22" height="22" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M6 7h12l1.2 13H4.8L6 7Z"/><path d="M9 7a3 3 0 0 1 6 0"/></svg>',
};

const state = {
  tab: "active",
  items: loadJson(STORAGE_KEY, []),
  prefs: loadJson(PREFS_KEY, {}),
  searchCache: loadJson(SEARCH_CACHE_KEY, {}),
  pickerItemId: null,
  enteredIds: new Set(),
};

const els = {
  pageTitle: document.getElementById("pageTitle"),
  headerTotal: document.getElementById("headerTotal"),
  headerSummary: document.getElementById("headerSummary"),
  themeToggleBtn: document.getElementById("themeToggleBtn"),
  themeColorMeta: document.getElementById("themeColorMeta"),
  iosStatusBarMeta: document.getElementById("iosStatusBarMeta"),
  activeCount: document.getElementById("activeCount"),
  boughtCount: document.getElementById("boughtCount"),
  addForm: document.getElementById("addForm"),
  itemInput: document.getElementById("itemInput"),
  suggestBox: document.getElementById("suggestBox"),
  hintRow: document.getElementById("hintRow"),
  listViewport: document.getElementById("listViewport"),
  itemList: document.getElementById("itemList"),
  emptyState: document.getElementById("emptyState"),
  emptyIcon: document.getElementById("emptyIcon"),
  emptyTitle: document.getElementById("emptyTitle"),
  emptyDesc: document.getElementById("emptyDesc"),
  quickAdds: document.getElementById("quickAdds"),
  boughtActions: document.getElementById("boughtActions"),
  clearBoughtBtn: document.getElementById("clearBoughtBtn"),
  pickerBackdrop: document.getElementById("pickerBackdrop"),
  pickerSheet: document.querySelector(".sheet"),
  pickerQuery: document.getElementById("pickerQuery"),
  pickerList: document.getElementById("pickerList"),
  pickerListInner: document.getElementById("pickerListInner"),
  closePickerBtn: document.getElementById("closePickerBtn"),
  navPill: document.getElementById("navPill"),
};

const reduceMotion = window.matchMedia && window.matchMedia("(prefers-reduced-motion: reduce)").matches;

function animateSpring({
  from = 0,
  to = 0,
  velocity = 0,
  stiffness = 380,
  damping = 26,
  mass = 1,
  precision = 0.25,
  onUpdate,
  onComplete,
}) {
  if (reduceMotion) {
    onUpdate(to);
    if (onComplete) onComplete();
    return () => {};
  }

  let x = from;
  let v = velocity;
  let last = performance.now();
  let rafId = 0;
  let cancelled = false;

  const step = (now) => {
    if (cancelled) return;
    const dt = Math.min(0.032, (now - last) / 1000);
    last = now;

    const force = -stiffness * (x - to) - damping * v;
    v += (force / mass) * dt;
    x += v * dt;

    onUpdate(x);

    if (Math.abs(x - to) < precision && Math.abs(v) < precision * 4) {
      onUpdate(to);
      if (onComplete) onComplete();
      return;
    }
    rafId = requestAnimationFrame(step);
  };

  rafId = requestAnimationFrame(step);
  return () => {
    cancelled = true;
    cancelAnimationFrame(rafId);
  };
}

let navPillX = 0;
let stopNavPill = null;

function positionNavPill(instant = false) {
  if (!els.navPill) return;
  const activeBtn = document.querySelector(".nav-item.is-active");
  if (!activeBtn) return;
  const targetX = activeBtn.offsetLeft + (activeBtn.offsetWidth - els.navPill.offsetWidth) / 2 - els.navPill.offsetLeft;

  if (stopNavPill) stopNavPill();
  if (instant) {
    navPillX = targetX;
    els.navPill.style.transform = `translate3d(${targetX}px, 0, 0)`;
    return;
  }

  stopNavPill = animateSpring({
    from: navPillX,
    to: targetX,
    stiffness: 420,
    damping: 26,
    mass: 0.9,
    precision: 0.2,
    onUpdate: (x) => {
      navPillX = x;
      els.navPill.style.transform = `translate3d(${x}px, 0, 0)`;
    },
  });
}

function applyTheme(theme) {
  const next = theme === "dark" ? "dark" : "light";
  document.documentElement.setAttribute("data-theme", next);
  if (els.themeToggleBtn) {
    els.themeToggleBtn.innerHTML = next === "dark" ? ICONS.sun : ICONS.moon;
    els.themeToggleBtn.setAttribute("aria-label", next === "dark" ? "Включить светлую тему" : "Включить тёмную тему");
  }
  if (els.themeColorMeta) {
    els.themeColorMeta.setAttribute("content", next === "dark" ? "#111111" : "#f5f5f4");
  }
  if (els.iosStatusBarMeta) {
    els.iosStatusBarMeta.setAttribute("content", next === "dark" ? "black" : "default");
  }
  if (window.MagnitBridge && typeof window.MagnitBridge.setSystemBars === "function") {
    window.MagnitBridge.setSystemBars(next);
  }
  try {
    localStorage.setItem(THEME_KEY, next);
  } catch {
    // ignore private mode quota errors
  }
}

function initTheme() {
  let saved = null;
  try {
    saved = localStorage.getItem(THEME_KEY);
  } catch {
    saved = null;
  }
  if (saved === "light" || saved === "dark") {
    applyTheme(saved);
  } else {
    applyTheme("light");
  }
}

function pluralItems(n) {
  const mod10 = n % 10;
  const mod100 = n % 100;
  if (mod10 === 1 && mod100 !== 11) return `${n} товар`;
  if (mod10 >= 2 && mod10 <= 4 && (mod100 < 12 || mod100 > 14)) return `${n} товара`;
  return `${n} товаров`;
}

function loadJson(key, fallback) {
  try {
    const raw = localStorage.getItem(key);
    return raw ? JSON.parse(raw) : fallback;
  } catch {
    return fallback;
  }
}

function saveState() {
  localStorage.setItem(STORAGE_KEY, JSON.stringify(state.items));
  localStorage.setItem(PREFS_KEY, JSON.stringify(state.prefs));
  try {
    localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(state.searchCache));
  } catch {
    state.searchCache = {};
  }
}

function getCachedCandidates(query) {
  const key = normalize(query);
  const entry = state.searchCache[key];
  if (!entry || !Array.isArray(entry.items)) return null;
  if (Date.now() - (entry.ts || 0) > SEARCH_CACHE_TTL_MS) return null;
  return entry.items;
}

function setCachedCandidates(query, items) {
  const key = normalize(query);
  state.searchCache[key] = { ts: Date.now(), items };
  try {
    localStorage.setItem(SEARCH_CACHE_KEY, JSON.stringify(state.searchCache));
  } catch {
    // ignore quota errors
  }
}

function normalize(text) {
  return text.trim().toLowerCase().replace(/\s+/g, " ");
}

function formatPrice(value) {
  if (typeof value !== "number" || Number.isNaN(value)) return "";
  const formatted = Number.isInteger(value) ? String(value) : value.toFixed(2).replace(".", ",");
  return `${formatted} ₽`;
}

function formatTime(iso) {
  if (!iso) return "";
  const d = new Date(iso);
  return d.toLocaleString("ru-RU", {
    day: "numeric",
    month: "short",
    hour: "2-digit",
    minute: "2-digit",
  });
}

function makeId() {
  return typeof crypto !== "undefined" && crypto.randomUUID
    ? crypto.randomUUID()
    : `${Date.now()}-${Math.random().toString(16).slice(2)}`;
}

const pendingBridge = new Map();
let bridgeSeq = 0;

window.__onMagnitResult = function (reqId, rawJson) {
  const entry = pendingBridge.get(reqId);
  if (!entry) return;
  pendingBridge.delete(reqId);
  try {
    const data = JSON.parse(rawJson);
    if (data.error) {
      entry.reject(new Error(data.error));
    } else {
      entry.resolve(Array.isArray(data.items) ? data.items : []);
    }
  } catch (err) {
    entry.reject(err);
  }
};

function fetchCandidates(query) {
  const cached = getCachedCandidates(query);
  if (cached) {
    return Promise.resolve(cached);
  }
  if (window.MagnitBridge && typeof window.MagnitBridge.searchAsync === "function") {
    return new Promise((resolve, reject) => {
      const reqId = `r${++bridgeSeq}`;
      pendingBridge.set(reqId, {
        resolve: (items) => {
          setCachedCandidates(query, items);
          resolve(items);
        },
        reject,
      });
      window.MagnitBridge.searchAsync(reqId, query);
    });
  }
  return fetch(`/api/search?q=${encodeURIComponent(query)}`).then(async (res) => {
    const data = await res.json();
    if (!res.ok) {
      throw new Error(data.error || "Ошибка поиска");
    }
    const items = Array.isArray(data.items) ? data.items : [];
    setCachedCandidates(query, items);
    return items;
  });
}

async function hydrateItem(itemId) {
  const item = state.items.find((x) => x.id === itemId);
  if (!item) return;

  item.loading = true;
  item.error = null;
  render();

  try {
    const candidates = await fetchCandidates(item.query);
    const current = state.items.find((x) => x.id === itemId);
    if (!current) return;

    current.candidates = candidates;
    current.loading = false;

    const preferredId = state.prefs[normalize(current.query)];
    const chosen =
      candidates.find((c) => c.id === preferredId) ||
      candidates[0] ||
      null;

    if (chosen) {
      applyCandidate(current, chosen);
    } else {
      current.error = "Не найдено в Магните";
    }
  } catch (err) {
    const current = state.items.find((x) => x.id === itemId);
    if (!current) return;
    current.loading = false;
    current.error = err.message || "Ошибка загрузки";
  }

  saveState();
  render();
  if (state.pickerItemId === itemId) {
    renderPicker();
  }
}

function applyCandidate(item, candidate) {
  item.productId = candidate.id;
  item.productName = candidate.name;
  item.priceRub = candidate.priceRub;
  item.oldPriceRub = candidate.oldPriceRub;
  item.discountPercent = candidate.discountPercent;
  item.imageUrl = candidate.imageUrl;
  item.weighted = candidate.weighted;
  item.error = null;
}

function addItem(rawText) {
  const query = rawText.trim().replace(/\s+/g, " ");
  if (query.length < 2) return;

  const item = {
    id: makeId(),
    query,
    qty: 1,
    boughtAt: null,
    loading: true,
    error: null,
    candidates: [],
    productId: null,
    productName: null,
    priceRub: null,
    oldPriceRub: null,
    discountPercent: null,
    imageUrl: null,
    weighted: false,
  };

  state.items.unshift(item);
  state.tab = "active";
  saveState();
  render();
  hydrateItem(item.id);
}

function markBought(itemId) {
  const item = state.items.find((x) => x.id === itemId);
  if (!item) return;
  item.boughtAt = new Date().toISOString();
  saveState();
  render();
}

function restoreItem(itemId) {
  const item = state.items.find((x) => x.id === itemId);
  if (!item) return;
  item.boughtAt = null;
  saveState();
  render();
}

function deleteItem(itemId) {
  state.items = state.items.filter((x) => x.id !== itemId);
  saveState();
  render();
}

function changeQty(itemId, delta) {
  const item = state.items.find((x) => x.id === itemId);
  if (!item) return;
  item.qty = Math.max(1, Math.min(99, item.qty + delta));
  saveState();
  render();
}

let stopSheetAnim = null;
let sheetY = 0;

function openPicker(itemId) {
  const item = state.items.find((x) => x.id === itemId);
  if (!item) return;
  state.pickerItemId = itemId;
  els.pickerBackdrop.hidden = false;
  renderPicker();

  const startY = Math.max(260, window.innerHeight * 0.55);
  sheetY = startY;
  els.pickerSheet.style.transform = `translate3d(0, ${startY}px, 0)`;
  requestAnimationFrame(() => {
    els.pickerBackdrop.classList.add("is-open");
    if (stopSheetAnim) stopSheetAnim();
    stopSheetAnim = animateSpring({
      from: startY,
      to: 0,
      stiffness: 340,
      damping: 26,
      mass: 0.95,
      precision: 0.3,
      onUpdate: (y) => {
        sheetY = y;
        els.pickerSheet.style.transform = `translate3d(0, ${y}px, 0)`;
      },
    });
  });

  if (!item.loading && (!item.candidates || item.candidates.length === 0)) {
    hydrateItem(itemId);
  }
}

function closePicker() {
  state.pickerItemId = null;
  els.pickerBackdrop.classList.remove("is-open");
  const endY = Math.max(260, els.pickerSheet.offsetHeight + 40);
  if (stopSheetAnim) stopSheetAnim();
  stopSheetAnim = animateSpring({
    from: sheetY,
    to: endY,
    stiffness: 420,
    damping: 36,
    mass: 0.9,
    precision: 2,
    onUpdate: (y) => {
      sheetY = y;
      els.pickerSheet.style.transform = `translate3d(0, ${y}px, 0)`;
    },
    onComplete: () => {
      if (state.pickerItemId === null) {
        els.pickerBackdrop.hidden = true;
      }
    },
  });
}

function renderPicker() {
  const item = state.items.find((x) => x.id === state.pickerItemId);
  if (!item) {
    closePicker();
    return;
  }

  els.pickerQuery.textContent = `Запрос: «${item.query}»`;
  els.pickerListInner.innerHTML = "";

  if (item.loading) {
    const msg = document.createElement("div");
    msg.className = "picker-empty";
    msg.textContent = "Поиск в Магните…";
    els.pickerListInner.appendChild(msg);
    return;
  }

  if (!item.candidates || item.candidates.length === 0) {
    const msg = document.createElement("div");
    msg.className = "picker-empty";
    msg.textContent = item.error || "Подходящие товары не найдены";
    els.pickerListInner.appendChild(msg);
    return;
  }

  for (const cand of item.candidates) {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "picker-item" + (cand.id === item.productId ? " is-selected" : "");

    const thumb = createThumb(cand.imageUrl, cand.name);
    const body = document.createElement("div");
    body.className = "card-body";

    const title = document.createElement("div");
    title.className = "card-title";
    title.textContent = cand.name;

    const meta = document.createElement("div");
    meta.className = "card-meta";
    if (cand.priceRub !== null) {
      const price = document.createElement("span");
      price.className = "card-price";
      price.textContent = formatPrice(cand.priceRub);
      meta.appendChild(price);
    }
    if (cand.oldPriceRub && cand.oldPriceRub > (cand.priceRub || 0)) {
      const old = document.createElement("span");
      old.className = "card-old-price";
      old.textContent = formatPrice(cand.oldPriceRub);
      meta.appendChild(old);
    }
    if (cand.weighted) {
      const tag = document.createElement("span");
      tag.textContent = "весовой";
      meta.appendChild(tag);
    }

    body.append(title, meta);
    btn.append(thumb, body);

    btn.addEventListener("click", () => {
      applyCandidate(item, cand);
      state.prefs[normalize(item.query)] = cand.id;
      saveState();
      closePicker();
      render();
    });

    els.pickerListInner.appendChild(btn);
  }
}

function createThumb(url, alt) {
  const wrap = document.createElement("div");
  wrap.className = "card-thumb";
  if (url) {
    const img = document.createElement("img");
    img.src = url;
    img.alt = alt || "";
    img.loading = "lazy";
    img.referrerPolicy = "no-referrer";
    img.draggable = false;
    img.addEventListener("error", () => {
      wrap.innerHTML = ICONS.image;
    });
    wrap.appendChild(img);
  } else {
    wrap.innerHTML = ICONS.image;
  }
  return wrap;
}

function attachSwipe(row, card, itemId, onTap) {
  let pointerId = null;
  let startX = 0;
  let startY = 0;
  let lastX = 0;
  let lastTime = 0;
  let velocityX = 0; // px/s
  let dx = 0;
  let currentX = 0;
  let lockedAxis = null;
  let captured = false;
  let suppressClick = false;
  let stopSpring = null;

  const setX = (x) => {
    currentX = x;
    card.style.transform = `translate3d(${x}px, 0, 0)`;
  };

  card.addEventListener("pointerdown", (e) => {
    if (e.button !== 0 && e.pointerType === "mouse") return;
    if (e.target.closest(".card-controls")) return;
    if (stopSpring) {
      stopSpring();
      stopSpring = null;
    }
    pointerId = e.pointerId;
    startX = e.clientX - currentX;
    startY = e.clientY;
    lastX = e.clientX;
    lastTime = performance.now();
    velocityX = 0;
    dx = currentX;
    lockedAxis = null;
    captured = false;
    suppressClick = false;
  });

  card.addEventListener("pointermove", (e) => {
    if (pointerId !== e.pointerId) return;
    const rawX = e.clientX - startX;
    const rawY = e.clientY - startY;

    if (!lockedAxis) {
      if (Math.abs(rawX - currentX) > 6 || Math.abs(rawY) > 6) {
        lockedAxis = Math.abs(rawX - currentX) >= Math.abs(rawY) ? "x" : "y";
        if (lockedAxis === "x") {
          suppressClick = true;
          try {
            card.setPointerCapture(pointerId);
            captured = true;
          } catch {
            captured = false;
          }
        } else {
          pointerId = null;
          return;
        }
      } else {
        return;
      }
    }
    if (lockedAxis !== "x") return;

    const now = performance.now();
    const dt = Math.max(1, now - lastTime);
    const instVel = ((e.clientX - lastX) / dt) * 1000;
    velocityX = velocityX * 0.4 + instVel * 0.6;
    lastX = e.clientX;
    lastTime = now;

    // rubber-band resistance when pulling left
    dx = rawX >= 0 ? rawX : rawX * 0.22;
    const threshold = Math.min(SWIPE_MAX_PX, Math.max(64, row.offsetWidth * SWIPE_RATIO));
    row.classList.add("is-swiping");
    row.classList.toggle("is-ready", dx >= threshold);
    setX(dx);
  });

  const finish = (e) => {
    if (pointerId !== e.pointerId) return;
    const threshold = Math.min(SWIPE_MAX_PX, Math.max(64, row.offsetWidth * SWIPE_RATIO));
    const shouldCommit =
      lockedAxis === "x" &&
      (dx >= threshold || (dx >= SWIPE_MIN_PX && velocityX >= SWIPE_FLICK_VELOCITY * 1000));

    if (captured) {
      try {
        card.releasePointerCapture(pointerId);
      } catch {
        // ignore if already released
      }
    }

    pointerId = null;
    captured = false;
    row.classList.remove("is-swiping");

    if (shouldCommit) {
      row.classList.add("is-committing");
      const targetX = row.offsetWidth + 24;
      stopSpring = animateSpring({
        from: currentX,
        to: targetX,
        velocity: Math.max(velocityX, 900),
        stiffness: 320,
        damping: 28,
        precision: 2,
        onUpdate: (x) => setX(x),
        onComplete: () => {
          row.style.overflow = "hidden";
          const h = row.offsetHeight;
          animateSpring({
            from: h,
            to: 0,
            stiffness: 380,
            damping: 32,
            precision: 1,
            onUpdate: (val) => {
              row.style.height = `${Math.max(0, val)}px`;
              row.style.opacity = String(Math.max(0, val / Math.max(1, h)));
            },
            onComplete: () => markBought(itemId),
          });
        },
      });
    } else {
      row.classList.remove("is-ready");
      stopSpring = animateSpring({
        from: currentX,
        to: 0,
        velocity: velocityX,
        stiffness: 380,
        damping: 22,
        mass: 0.9,
        precision: 0.25,
        onUpdate: (x) => setX(x),
        onComplete: () => {
          currentX = 0;
          card.style.transform = "";
        },
      });
    }
  };

  card.addEventListener("pointerup", finish);
  card.addEventListener("pointercancel", finish);

  card.addEventListener("click", (e) => {
    if (e.target.closest(".card-controls")) return;
    if (suppressClick) {
      e.preventDefault();
      e.stopPropagation();
      suppressClick = false;
      return;
    }
    onTap();
  });
}

function buildRow(item, isBought) {
  const row = document.createElement("div");
  row.className = "swipe-row";

  if (!isBought) {
    const bg = document.createElement("div");
    bg.className = "swipe-bg";
    bg.innerHTML = `${ICONS.check}<span>В купленное</span>`;
    row.appendChild(bg);
  }

  const card = document.createElement("div");
  card.className = "card";

  const thumb = createThumb(item.imageUrl, item.productName || item.query);

  const body = document.createElement("div");
  body.className = "card-body";
  body.setAttribute("role", "button");
  body.setAttribute("tabindex", "0");
  body.addEventListener("keydown", (e) => {
    if (e.key === "Enter" || e.key === " ") {
      e.preventDefault();
      openPicker(item.id);
    }
  });

  const title = document.createElement("div");
  title.className = "card-title";
  title.textContent = item.productName || item.query;

  const meta = document.createElement("div");
  meta.className = "card-meta";

  if (item.loading) {
    const status = document.createElement("span");
    status.className = "card-status";
    status.textContent = "Поиск в Магните…";
    meta.appendChild(status);
  } else if (item.error && !item.priceRub) {
    const err = document.createElement("span");
    err.className = "card-error";
    err.textContent = item.error;
    meta.appendChild(err);
  } else {
    if (typeof item.priceRub === "number") {
      const price = document.createElement("span");
      price.className = "card-price";
      price.textContent = formatPrice(item.priceRub * item.qty);
      meta.appendChild(price);
    }
    if (item.oldPriceRub && item.oldPriceRub > (item.priceRub || 0)) {
      const old = document.createElement("span");
      old.className = "card-old-price";
      old.textContent = formatPrice(item.oldPriceRub * item.qty);
      meta.appendChild(old);
    }
    if (isBought && item.boughtAt) {
      const time = document.createElement("span");
      time.textContent = formatTime(item.boughtAt);
      meta.appendChild(time);
    }
  }

  body.append(title, meta);

  const controls = document.createElement("div");
  controls.className = "card-controls";

  if (!isBought) {
    const qty = document.createElement("div");
    qty.className = "qty";

    const minus = document.createElement("button");
    minus.type = "button";
    minus.className = "qty-btn";
    minus.textContent = "−";
    minus.setAttribute("aria-label", "Уменьшить количество");
    minus.addEventListener("click", () => changeQty(item.id, -1));

    const val = document.createElement("span");
    val.className = "qty-val";
    val.textContent = String(item.qty);

    const plus = document.createElement("button");
    plus.type = "button";
    plus.className = "qty-btn";
    plus.textContent = "+";
    plus.setAttribute("aria-label", "Увеличить количество");
    plus.addEventListener("click", () => changeQty(item.id, 1));

    qty.append(minus, val, plus);

    const checkBtn = document.createElement("button");
    checkBtn.type = "button";
    checkBtn.className = "icon-btn is-check";
    checkBtn.innerHTML = ICONS.check;
    checkBtn.setAttribute("aria-label", "Отметить купленным");
    checkBtn.addEventListener("click", () => markBought(item.id));

    controls.append(qty, checkBtn);
  } else {
    const undoBtn = document.createElement("button");
    undoBtn.type = "button";
    undoBtn.className = "icon-btn";
    undoBtn.innerHTML = ICONS.undo;
    undoBtn.setAttribute("aria-label", "Вернуть в список");
    undoBtn.addEventListener("click", () => restoreItem(item.id));
    controls.appendChild(undoBtn);
  }

  const delBtn = document.createElement("button");
  delBtn.type = "button";
  delBtn.className = "icon-btn is-danger";
  delBtn.innerHTML = ICONS.trash;
  delBtn.setAttribute("aria-label", "Удалить");
  delBtn.addEventListener("click", () => deleteItem(item.id));
  controls.appendChild(delBtn);

  card.append(thumb, body, controls);
  row.appendChild(card);

  if (!isBought) {
    attachSwipe(row, card, item.id, () => openPicker(item.id));
  } else {
    card.addEventListener("click", (e) => {
      if (e.target.closest(".card-controls")) return;
      openPicker(item.id);
    });
  }

  return row;
}

function render() {
  const active = state.items.filter((x) => !x.boughtAt);
  const bought = state.items
    .filter((x) => x.boughtAt)
    .sort((a, b) => (b.boughtAt || "").localeCompare(a.boughtAt || ""));

  const list = state.tab === "active" ? active : bought;
  const total = list.reduce((sum, item) => sum + (item.priceRub || 0) * item.qty, 0);

  els.pageTitle.textContent = state.tab === "active" ? "Список" : "Куплено";
  els.activeCount.textContent = String(active.length);
  els.activeCount.hidden = active.length === 0;
  els.boughtCount.textContent = String(bought.length);
  els.boughtCount.hidden = bought.length === 0;
  els.headerTotal.textContent = formatPrice(total) || "0 ₽";
  els.headerSummary.textContent = state.tab === "active"
    ? pluralItems(active.length)
    : `Куплено: ${pluralItems(bought.length)}`;

  document.querySelectorAll(".nav-item").forEach((btn) => {
    const isCurrent = btn.dataset.tab === state.tab;
    btn.classList.toggle("is-active", isCurrent);
    btn.setAttribute("aria-selected", String(isCurrent));
  });

  els.hintRow.hidden = state.tab !== "active" || active.length === 0;
  els.boughtActions.hidden = state.tab !== "bought" || bought.length === 0;

  els.itemList.innerHTML = "";
  list.forEach((item, index) => {
    const row = buildRow(item, state.tab === "bought");
    if (!state.enteredIds.has(item.id)) {
      row.classList.add("is-entering");
      row.style.opacity = "0";
      row.style.transform = "translate3d(0, 18px, 0)";
      state.enteredIds.add(item.id);
      const delay = Math.min(index * 32, 160);
      window.setTimeout(() => {
        animateSpring({
          from: 18,
          to: 0,
          stiffness: 340,
          damping: 24,
          mass: 0.9,
          precision: 0.25,
          onUpdate: (y) => {
            row.style.transform = `translate3d(0, ${y}px, 0)`;
            row.style.opacity = String(Math.min(1, Math.max(0, 1 - y / 18)));
          },
          onComplete: () => {
            row.style.transform = "";
            row.style.opacity = "";
            row.classList.remove("is-entering");
          },
        });
      }, delay);
    }
    els.itemList.appendChild(row);
  });

  positionNavPill(false);

  els.emptyState.hidden = list.length > 0;
  if (els.listViewport) {
    els.listViewport.hidden = list.length === 0;
  }
  els.quickAdds.hidden = state.tab !== "active" || list.length > 0;
  if (list.length === 0) {
    if (state.tab === "active") {
      els.emptyIcon.innerHTML = ICONS.listEmpty;
      els.emptyTitle.textContent = "Список пуст";
      els.emptyDesc.textContent = "Введите название товара — цена и фото подтянутся из Магнита";
    } else {
      els.emptyIcon.innerHTML = ICONS.bagEmpty;
      els.emptyTitle.textContent = "Покупок пока нет";
      els.emptyDesc.textContent = "Смахните нужный товар вправо во вкладке «Список»";
    }
  }
}

els.themeToggleBtn.addEventListener("click", () => {
  const current = document.documentElement.getAttribute("data-theme");
  applyTheme(current === "dark" ? "light" : "dark");
});

els.quickAdds.addEventListener("click", (e) => {
  const btn = e.target.closest("[data-quick]");
  if (!btn) return;
  addItem(btn.dataset.quick);
});

let suggestItems = [];
let suggestIndex = -1;

function levenshtein(a, b) {
  if (a === b) return 0;
  const n = a.length;
  const m = b.length;
  if (n === 0) return m;
  if (m === 0) return n;
  let prev = new Array(m + 1);
  let curr = new Array(m + 1);
  for (let j = 0; j <= m; j++) prev[j] = j;
  for (let i = 1; i <= n; i++) {
    curr[0] = i;
    const ca = a.charCodeAt(i - 1);
    for (let j = 1; j <= m; j++) {
      const cost = ca === b.charCodeAt(j - 1) ? 0 : 1;
      curr[j] = Math.min(prev[j] + 1, curr[j - 1] + 1, prev[j - 1] + cost);
    }
    const tmp = prev;
    prev = curr;
    curr = tmp;
  }
  return prev[m];
}

function getFuzzyScore(q, candidateKey) {
  if (candidateKey === q) return 0;
  if (candidateKey.startsWith(q)) return 1;
  if (candidateKey.includes(q)) return 2;
  if (q.length < 3) return null;

  const maxDist = q.length <= 4 ? 1 : q.length <= 7 ? 2 : 3;
  let best = Infinity;
  const words = candidateKey.split(" ");
  for (const w of words) {
    if (Math.abs(w.length - q.length) > maxDist) continue;
    const d = levenshtein(q, w);
    if (d < best) best = d;
    if (w.length > q.length) {
      const dp = levenshtein(q, w.slice(0, q.length));
      if (dp < best) best = dp;
    }
  }
  if (Math.abs(candidateKey.length - q.length) <= maxDist) {
    const df = levenshtein(q, candidateKey);
    if (df < best) best = df;
  }
  if (best <= maxDist) {
    return 10 + best;
  }
  return null;
}

function getSuggestions(raw) {
  const q = normalize(raw);
  if (!q) return [];

  const seen = new Set();
  const result = [];
  const push = (label, isHistory) => {
    const key = normalize(label);
    if (!key || seen.has(key)) return;
    const score = getFuzzyScore(q, key);
    if (score === null) return;
    seen.add(key);
    result.push({ label, key, isHistory, score });
  };

  for (const item of state.items) {
    if (item.query) push(item.query, true);
  }
  for (const key of Object.keys(state.searchCache || {})) {
    const cap = key.charAt(0).toUpperCase() + key.slice(1);
    push(cap, true);
  }
  for (const word of window.PRODUCT_SUGGESTIONS || []) {
    push(word, false);
  }

  result.sort((a, b) => {
    if (a.score !== b.score) return a.score - b.score;
    if (a.isHistory !== b.isHistory) return a.isHistory ? -1 : 1;
    return a.key.length - b.key.length;
  });

  return result.slice(0, 6);
}

function hideSuggestions() {
  suggestItems = [];
  suggestIndex = -1;
  if (els.suggestBox) {
    els.suggestBox.hidden = true;
    els.suggestBox.innerHTML = "";
  }
}

function renderSuggestions() {
  if (!els.suggestBox) return;
  suggestItems = getSuggestions(els.itemInput.value);
  suggestIndex = -1;

  if (suggestItems.length === 0) {
    hideSuggestions();
    return;
  }

  els.suggestBox.innerHTML = "";
  suggestItems.forEach((entry, idx) => {
    const btn = document.createElement("button");
    btn.type = "button";
    btn.className = "suggest-item";
    btn.setAttribute("role", "option");
    btn.dataset.index = String(idx);

    const text = document.createElement("span");
    text.textContent = entry.label;
    btn.appendChild(text);

    if (entry.isHistory) {
      const tag = document.createElement("span");
      tag.className = "suggest-tag";
      tag.textContent = "история";
      btn.appendChild(tag);
    }

    btn.addEventListener("mousedown", (e) => {
      e.preventDefault();
      addItem(entry.label);
      els.itemInput.value = "";
      hideSuggestions();
      els.itemInput.focus();
    });

    els.suggestBox.appendChild(btn);
  });
  els.suggestBox.hidden = false;
}

function highlightSuggestion() {
  if (!els.suggestBox) return;
  els.suggestBox.querySelectorAll(".suggest-item").forEach((el, idx) => {
    el.classList.toggle("is-active", idx === suggestIndex);
  });
}

els.itemInput.addEventListener("input", renderSuggestions);
els.itemInput.addEventListener("focus", () => {
  if (els.itemInput.value.trim()) renderSuggestions();
});
els.itemInput.addEventListener("keydown", (e) => {
  if (els.suggestBox.hidden || suggestItems.length === 0) return;
  if (e.key === "ArrowDown") {
    e.preventDefault();
    suggestIndex = (suggestIndex + 1) % suggestItems.length;
    highlightSuggestion();
  } else if (e.key === "ArrowUp") {
    e.preventDefault();
    suggestIndex = (suggestIndex - 1 + suggestItems.length) % suggestItems.length;
    highlightSuggestion();
  } else if (e.key === "Enter" && suggestIndex >= 0) {
    e.preventDefault();
    const chosen = suggestItems[suggestIndex];
    addItem(chosen.label);
    els.itemInput.value = "";
    hideSuggestions();
  } else if (e.key === "Escape") {
    hideSuggestions();
  }
});

document.addEventListener("click", (e) => {
  if (!e.target.closest(".add-form")) hideSuggestions();
});

els.addForm.addEventListener("submit", (e) => {
  e.preventDefault();
  addItem(els.itemInput.value);
  els.itemInput.value = "";
  hideSuggestions();
  els.itemInput.focus();
});

document.querySelectorAll(".nav-item").forEach((btn) => {
  btn.addEventListener("click", () => {
    if (state.tab === btn.dataset.tab) return;
    state.tab = btn.dataset.tab;
    state.enteredIds.clear();
    render();
  });
});

els.clearBoughtBtn.addEventListener("click", () => {
  state.items = state.items.filter((x) => !x.boughtAt);
  saveState();
  render();
});

els.closePickerBtn.addEventListener("click", closePicker);
els.pickerBackdrop.addEventListener("click", (e) => {
  if (e.target === els.pickerBackdrop) closePicker();
});

document.addEventListener("keydown", (e) => {
  if (e.key === "Escape" && !els.pickerBackdrop.hidden) closePicker();
});

function rubberBand(offset, limit = 86) {
  const abs = Math.abs(offset);
  const damped = (1 - 1 / (abs * 0.0085 + 1)) * limit;
  return offset < 0 ? -damped : damped;
}

function attachOverscroll(targetEl, moveEl, getScrollMetrics) {
  if (!targetEl || !moveEl) return;
  let pullY = 0;
  let stopSpring = null;
  let wheelTimer = 0;

  const setY = (y) => {
    pullY = y;
    moveEl.style.transform = Math.abs(y) < 0.1 ? "" : `translate3d(0, ${y}px, 0)`;
  };

  const snapBack = (vel = 0) => {
    if (stopSpring) stopSpring();
    if (Math.abs(pullY) < 0.5) {
      setY(0);
      return;
    }
    stopSpring = animateSpring({
      from: pullY,
      to: 0,
      velocity: vel,
      stiffness: 520,
      damping: 26,
      mass: 0.8,
      precision: 0.2,
      onUpdate: (y) => setY(y),
      onComplete: () => setY(0),
    });
  };

  // Touch overscroll (must use touch events with passive:false so mobile browsers allow pull)
  let touchId = null;
  let tStartX = 0;
  let tStartY = 0;
  let tLastY = 0;
  let tLastTime = 0;
  let tVel = 0;
  let tAxis = null;
  let tPulling = false;

  targetEl.addEventListener(
    "touchstart",
    (e) => {
      if (e.touches.length !== 1) return;
      if (e.target.closest("input, .bottom-nav, .sheet-backdrop:not([hidden])") && targetEl !== els.pickerList) {
        return;
      }
      if (stopSpring) {
        stopSpring();
        stopSpring = null;
      }
      const t = e.touches[0];
      touchId = t.identifier;
      tStartX = t.clientX;
      tStartY = t.clientY;
      tLastY = t.clientY;
      tLastTime = performance.now();
      tVel = 0;
      tAxis = null;
      tPulling = false;
    },
    { passive: true }
  );

  targetEl.addEventListener(
    "touchmove",
    (e) => {
      if (touchId === null) return;
      let t = null;
      for (let i = 0; i < e.touches.length; i++) {
        if (e.touches[i].identifier === touchId) {
          t = e.touches[i];
          break;
        }
      }
      if (!t) return;

      const rawX = t.clientX - tStartX;
      const rawY = t.clientY - tStartY;

      if (!tAxis) {
        if (Math.abs(rawX) > 6 || Math.abs(rawY) > 6) {
          tAxis = Math.abs(rawY) > Math.abs(rawX) ? "y" : "x";
          if (tAxis !== "y") {
            touchId = null;
            return;
          }
        } else {
          return;
        }
      }

      const { scrollTop, maxScroll } = getScrollMetrics();
      const notScrollable = maxScroll <= 2;
      const atTop = scrollTop <= 1 && rawY > 0;
      const atBottom = scrollTop >= maxScroll - 1 && rawY < 0;

      if (!tPulling) {
        if (notScrollable || atTop || atBottom) {
          tPulling = true;
          tStartY = t.clientY;
        } else {
          return;
        }
      }

      e.preventDefault();
      const now = performance.now();
      const dt = Math.max(1, now - tLastTime);
      tVel = tVel * 0.4 + (((t.clientY - tLastY) / dt) * 1000) * 0.6;
      tLastY = t.clientY;
      tLastTime = now;

      setY(rubberBand(t.clientY - tStartY, 100));
    },
    { passive: false }
  );

  const endTouch = () => {
    if (touchId === null) return;
    touchId = null;
    if (tPulling) {
      tPulling = false;
      snapBack(tVel * 0.25);
    }
  };
  targetEl.addEventListener("touchend", endTouch, { passive: true });
  targetEl.addEventListener("touchcancel", endTouch, { passive: true });

  // Mouse drag overscroll (for PC testing without touch emulation)
  let dragging = false;
  let mStartX = 0;
  let mStartY = 0;
  let mLastY = 0;
  let mLastTime = 0;
  let mVel = 0;
  let mAxis = null;
  let mPulling = false;

  targetEl.addEventListener("mousedown", (e) => {
    if (e.button !== 0) return;
    if (e.target.closest("input, button, .card, .bottom-nav, .sheet-backdrop:not([hidden])") && targetEl !== els.pickerList) {
      return;
    }
    if (stopSpring) {
      stopSpring();
      stopSpring = null;
    }
    dragging = true;
    mStartX = e.clientX;
    mStartY = e.clientY;
    mLastY = e.clientY;
    mLastTime = performance.now();
    mVel = 0;
    mAxis = null;
    mPulling = false;
  });

  window.addEventListener("mousemove", (e) => {
    if (!dragging) return;
    const rawX = e.clientX - mStartX;
    const rawY = e.clientY - mStartY;

    if (!mAxis) {
      if (Math.abs(rawX) > 5 || Math.abs(rawY) > 5) {
        mAxis = Math.abs(rawY) > Math.abs(rawX) ? "y" : "x";
        if (mAxis !== "y") {
          dragging = false;
          return;
        }
      } else {
        return;
      }
    }

    const { scrollTop, maxScroll } = getScrollMetrics();
    const notScrollable = maxScroll <= 2;
    const atTop = scrollTop <= 1 && rawY > 0;
    const atBottom = scrollTop >= maxScroll - 1 && rawY < 0;

    if (!mPulling && (notScrollable || atTop || atBottom)) {
      mPulling = true;
      mStartY = e.clientY;
    }
    if (!mPulling) return;

    const now = performance.now();
    const dt = Math.max(1, now - mLastTime);
    mVel = mVel * 0.4 + (((e.clientY - mLastY) / dt) * 1000) * 0.6;
    mLastY = e.clientY;
    mLastTime = now;
    setY(rubberBand(e.clientY - mStartY, 100));
  });

  window.addEventListener("mouseup", () => {
    if (!dragging) return;
    dragging = false;
    if (mPulling) {
      mPulling = false;
      snapBack(mVel * 0.25);
    }
  });

  // Mouse wheel / trackpad overscroll bounce at edges or when not scrollable
  targetEl.addEventListener(
    "wheel",
    (e) => {
      if (Math.abs(e.deltaY) < 1) return;
      if (targetEl !== els.pickerList && !els.pickerBackdrop.hidden) return;
      const { scrollTop, maxScroll } = getScrollMetrics();
      const notScrollable = maxScroll <= 2;
      const atTop = scrollTop <= 1 && e.deltaY < 0;
      const atBottom = scrollTop >= maxScroll - 1 && e.deltaY > 0;
      if (!notScrollable && !atTop && !atBottom) return;

      if (stopSpring) {
        stopSpring();
        stopSpring = null;
      }
      const next = rubberBand(pullY - e.deltaY * 0.65, 76);
      setY(next);
      clearTimeout(wheelTimer);
      wheelTimer = window.setTimeout(() => snapBack(0), 65);
    },
    { passive: true }
  );
}

attachOverscroll(els.listViewport, els.itemList, () => {
  const el = els.listViewport;
  if (!el || el.hidden) return { scrollTop: 0, maxScroll: 0 };
  const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
  return { scrollTop: el.scrollTop, maxScroll };
});

attachOverscroll(els.pickerList, els.pickerListInner, () => {
  const el = els.pickerList;
  const maxScroll = Math.max(0, el.scrollHeight - el.clientHeight);
  return { scrollTop: el.scrollTop, maxScroll };
});

function initSnow() {
  const canvas = document.getElementById("snowCanvas");
  if (!canvas || reduceMotion) return;
  const ctx = canvas.getContext("2d");
  if (!ctx) return;

  let width = 0;
  let height = 0;
  let dpr = 1;
  const count = 44;
  const flakes = [];

  const resetFlake = (f, randomY) => {
    f.x = Math.random() * width;
    f.y = randomY ? Math.random() * height : -10 - Math.random() * 40;
    f.r = 1.2 + Math.random() * 2.4;
    f.vy = 16 + Math.random() * 26;
    f.drift = 8 + Math.random() * 14;
    f.phase = Math.random() * Math.PI * 2;
    f.speed = 0.5 + Math.random() * 0.9;
    f.alpha = 0.25 + Math.random() * 0.45;
  };

  const resize = () => {
    dpr = Math.min(window.devicePixelRatio || 1, 2);
    width = window.innerWidth;
    height = window.innerHeight;
    canvas.width = Math.floor(width * dpr);
    canvas.height = Math.floor(height * dpr);
    ctx.setTransform(dpr, 0, 0, dpr, 0, 0);
  };

  resize();
  for (let i = 0; i < count; i++) {
    const f = {};
    resetFlake(f, true);
    flakes.push(f);
  }
  window.addEventListener("resize", resize, { passive: true });

  let last = performance.now();
  const draw = (now) => {
    const dt = Math.min(0.05, (now - last) / 1000);
    last = now;
    const isDark = document.documentElement.getAttribute("data-theme") === "dark";
    ctx.clearRect(0, 0, width, height);

    for (const f of flakes) {
      f.y += f.vy * dt;
      f.phase += f.speed * dt;
      const x = f.x + Math.sin(f.phase) * f.drift;
      if (f.y > height + 10) {
        resetFlake(f, false);
      }
      ctx.beginPath();
      ctx.arc(x, f.y, f.r, 0, Math.PI * 2);
      ctx.fillStyle = isDark
        ? `rgba(255, 255, 255, ${(f.alpha * 0.45).toFixed(3)})`
        : `rgba(110, 110, 115, ${(f.alpha * 0.38).toFixed(3)})`;
      ctx.fill();
    }
    requestAnimationFrame(draw);
  };
  requestAnimationFrame(draw);
}

initSnow();
initTheme();
render();
requestAnimationFrame(() => positionNavPill(true));
window.addEventListener("resize", () => positionNavPill(true));

if ("serviceWorker" in navigator && location.protocol.startsWith("http")) {
  window.addEventListener("load", () => {
    navigator.serviceWorker.register("sw.js").catch(() => {});
  });
}
