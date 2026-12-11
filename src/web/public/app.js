// Сейчас — веб-приложение диспетчера. Без сборки и зависимостей; весь API относительный (секретный путь прозрачен).

// ---------- Иконки (в духе SF Symbols) ----------
const I = {
  bolt: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M13.2 2.3 4.6 13.1c-.4.5 0 1.2.6 1.2h5.6l-1.4 7.1c-.1.7.8 1.1 1.2.5l8.6-10.8c.4-.5 0-1.2-.6-1.2h-5.6l1.4-7.1c.1-.7-.8-1.1-1.2-.5Z"/></svg>',
  list: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><path d="M9 6h11M9 12h11M9 18h11"/><circle cx="4.5" cy="6" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.5" cy="12" r="1.3" fill="currentColor" stroke="none"/><circle cx="4.5" cy="18" r="1.3" fill="currentColor" stroke="none"/></svg>',
  calendar: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9" stroke-linecap="round"><rect x="3.5" y="5" width="17" height="15.5" rx="3.5"/><path d="M3.5 10h17M8 3v4M16 3v4"/></svg>',
  more: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.9"><circle cx="12" cy="12" r="9"/><circle cx="8" cy="12" r="1.1" fill="currentColor"/><circle cx="12" cy="12" r="1.1" fill="currentColor"/><circle cx="16" cy="12" r="1.1" fill="currentColor"/></svg>',
  play: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M7 4.6v14.8c0 .8.9 1.3 1.6.8l11.3-7.4c.6-.4.6-1.2 0-1.6L8.6 3.8C7.9 3.3 7 3.8 7 4.6Z"/></svg>',
  clock: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><circle cx="12" cy="12" r="9"/><path d="M12 7v5l3 2"/></svg>',
  flag: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M5 21V4.5c0-.3.2-.6.5-.7C7.6 3 9.4 3.2 11.3 4c1.9.8 3.7 1 5.8.3.5-.2 1 .2 1 .7v8.3c0 .3-.2.6-.5.7-2.2.8-4.2.6-6.3-.3-1.6-.7-3.1-.9-4.8-.4V21H5Z"/></svg>',
  refresh: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.2" stroke-linecap="round" stroke-linejoin="round"><path d="M20 11a8 8 0 1 0-2.3 5.7"/><path d="M20 4v7h-7"/></svg>',
  check: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="3" stroke-linecap="round" stroke-linejoin="round"><path d="m5 12.5 4.5 4.5L19 7.5"/></svg>',
  pause: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6" y="4.5" width="4.2" height="15" rx="1.4"/><rect x="13.8" y="4.5" width="4.2" height="15" rx="1.4"/></svg>',
  half: '<svg viewBox="0 0 24 24"><circle cx="12" cy="12" r="8" fill="none" stroke="currentColor" stroke-width="2.4"/><path d="M12 4a8 8 0 0 1 0 16Z" fill="currentColor"/></svg>',
  wall: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M3 5h8v4H3zM13 5h8v4h-8zM3 11h4v4H3zM9 11h8v4H9zM19 11h2v4h-2zM3 17h8v3H3zM13 17h8v3h-8z"/></svg>',
  xmark: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round"><path d="M6 6l12 12M18 6 6 18"/></svg>',
  mic: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="8.5" y="2.5" width="7" height="12.5" rx="3.5"/><path d="M5.5 11.5a6.5 6.5 0 0 0 13 0" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"/><path d="M12 18v3.5" stroke="currentColor" stroke-width="2" stroke-linecap="round"/></svg>',
  stop: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="6.5" y="6.5" width="11" height="11" rx="2.5"/></svg>',
  up: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 19V5M5.5 11.5 12 5l6.5 6.5"/></svg>',
  plus: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.6" stroke-linecap="round"><path d="M12 5v14M5 12h14"/></svg>',
  chev: '<svg class="chev" viewBox="0 0 8 13" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="m1.5 1.5 5 5-5 5"/></svg>',
  sparkle: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2c.4 3.9 1.3 6.6 2.8 8.1C16.4 11.6 19 12.6 22 13c-3 .4-5.6 1.4-7.2 2.9C13.3 17.4 12.4 20.1 12 24c-.4-3.9-1.3-6.6-2.8-8.1C7.6 14.4 5 13.4 2 13c3-.4 5.6-1.4 7.2-2.9C10.7 8.6 11.6 5.9 12 2Z" transform="scale(.9) translate(1.3 0)"/></svg>',
  warn: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M10.3 3.9 2.4 17.8c-.8 1.3.2 3 1.7 3h15.8c1.5 0 2.5-1.7 1.7-3L13.7 3.9c-.8-1.3-2.6-1.3-3.4 0ZM12 8.2c.6 0 1 .5 1 1v4.6a1 1 0 1 1-2 0V9.2c0-.5.4-1 1-1Zm0 8.3a1.2 1.2 0 1 1 0 2.4 1.2 1.2 0 0 1 0-2.4Z"/></svg>',
  done: '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M12 2a10 10 0 1 0 0 20 10 10 0 0 0 0-20Zm4.7 7.7-5.4 6a1 1 0 0 1-1.5 0l-2.5-2.7a1 1 0 0 1 1.5-1.4l1.7 1.9 4.7-5.2a1 1 0 0 1 1.5 1.4Z"/></svg>',
  pc: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="4" y="5" width="16" height="11" rx="2"/><path d="M2 19h20"/></svg>',
  walk: '<svg viewBox="0 0 24 24" fill="currentColor"><circle cx="13.5" cy="4" r="2"/><path d="m9.8 8.6 3.4-1.4c.7-.3 1.5 0 1.9.6l1.6 2.8 2.6.9-.6 1.9-3.3-1.1-.9-1.5-1 3.6 2.6 2.8V22h-2v-4.2l-2.6-2.7-.9 3.6L6.2 22l-1.4-1.4 3.4-3.6 1.3-5.3-1.2.5v3H6.3V9.9l3.5-1.3Z"/></svg>',
  repeat: '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round" stroke-linejoin="round"><path d="M17 2l3 3-3 3"/><path d="M4 11V9a4 4 0 0 1 4-4h12"/><path d="M7 22l-3-3 3-3"/><path d="M20 13v2a4 4 0 0 1-4 4H4"/></svg>',
  grip: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="4" y="7" width="16" height="2" rx="1"/><rect x="4" y="11" width="16" height="2" rx="1"/><rect x="4" y="15" width="16" height="2" rx="1"/></svg>',
  chart: '<svg viewBox="0 0 24 24" fill="currentColor"><rect x="3.5" y="12" width="4" height="8.5" rx="1.4"/><rect x="10" y="7" width="4" height="13.5" rx="1.4"/><rect x="16.5" y="3.5" width="4" height="17" rx="1.4"/></svg>',
  activity: '<svg class="activity" viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2.4" stroke-linecap="round"><path d="M12 2.5v4" opacity="1"/><path d="M18.7 5.3l-2.8 2.8" opacity=".88"/><path d="M21.5 12h-4" opacity=".76"/><path d="M18.7 18.7l-2.8-2.8" opacity=".64"/><path d="M12 21.5v-4" opacity=".52"/><path d="M5.3 18.7l2.8-2.8" opacity=".4"/><path d="M2.5 12h4" opacity=".28"/><path d="M5.3 5.3l2.8 2.8" opacity=".16"/></svg>',
};
const PALETTE = ["#007aff", "#34c759", "#ff9500", "#af52de", "#ff2d55", "#5ac8fa", "#5856d6", "#ffcc00", "#a2845e", "#30b0c7"];
const REASONS = [
  ["time", "⏳", "Мало времени"], ["energy", "🪫", "Нет сил"], ["notready", "🤔", "Не готов"], ["nopc", "💻", "Нет ПК"],
  ["wait", "📨", "Жду ответа"], ["irrelevant", "🗑", "Неактуально"], ["nowant", "🙅", "Не хочу"], ["other", "✍️", "Другое"],
];
const SNOOZE = [["1h", "1 час"], ["2h", "2 часа"], ["eve", "Вечер"], ["tmr", "Завтра"]];
const RATING = [["0", "Не иду"], ["1", "Работаю"], ["2", "Мелочи"], ["3", "Не могу"]];
// На работе «Работаю» звучит странно: там — «Свободно» (можно делать свои дела) и «Занят»
const RATING_WORK = [["0", "Не иду"], ["1", "Свободно"], ["2", "Мелочи"], ["3", "Занят"]];
const ratingSet = (kind) => (kind === "work" || kind === "other" ? RATING_WORK : RATING);

// ---------- Утилиты ----------
const $ = (s, el = document) => el.querySelector(s);
const esc = (s) => String(s ?? "").replace(/[&<>"']/g, (c) => `&#${c.charCodeAt(0)};`);
const view = $("#view");
// Приложение для всех — /app/ (вход через Telegram, у каждого свои данные); иначе — старый секретный путь владельца
const MULTI = location.pathname.startsWith("/app/");
// Ключи хранилища в /app/ — со своим префиксом: на одном сайте не смешиваются со старым входом и чистятся при выходе
const LSP = MULTI ? "app:" : "";
const ls = (k, d) => { try { return localStorage.getItem(LSP + k) ?? d; } catch { return d; } };
const lsSet = (k, v) => { try { localStorage.setItem(LSP + k, v); } catch {} };
function lsClear() { try { for (const k of Object.keys(localStorage)) if (k.startsWith("app:")) localStorage.removeItem(k); } catch {} }
const S = {
  tab: ls("tab", "now"), meta: null, now: null, tasks: null, templates: null, filter: "active", day: 0, today: null,
  planMode: ls("planMode", "week"), week: null, weekOffset: 0, pairs: null, context: null, stats: null, busy: false,
  push: null, pushSub: null, stale: {}, nowSeq: 0, capturing: 0, statsWeek: 0, statsDay: null,
};

// ---------- Кэш: приложение открывается мгновенно с последними данными, свежие подтягиваются следом ----------
const CACHE_V = 3;
function saveCache() {
  try {
    localStorage.setItem(LSP + "cache", JSON.stringify({
      v: CACHE_V, at: Date.now(), d: new Date().toDateString(), meta: S.meta, now: S.now?.mode === "pending" ? null : S.now,
      tasks: S.tasks, templates: S.templates, week: S.weekOffset === 0 ? S.week : null, today: S.day === 0 ? S.today : null,
      stats: S.stats?.offset === 0 ? S.stats : null,
    }));
  } catch {}
}
function loadCache() {
  try {
    const c = JSON.parse(localStorage.getItem(LSP + "cache") || "null");
    if (!c || c.v !== CACHE_V || Date.now() - c.at > 3 * 864e5) return;
    const sameDay = c.d === new Date().toDateString();
    Object.assign(S, { meta: c.meta, now: c.now, tasks: c.tasks, templates: c.templates, week: sameDay ? c.week : null, today: sameDay ? c.today : null, stats: sameDay ? c.stats : null });
    S.stale = { now: true, tasks: true, day: true, more: true, stats: true };
  } catch {}
}
// Данные устарели: показываем что есть, при следующем открытии вкладки — перезапрос
const invalidate = (...tabs) => tabs.forEach((t) => (S.stale[t] = true));

// ---------- Новая версия после деплоя ----------
// Оболочка приложения берётся из кэша (быстрый старт), поэтому после деплоя открывается прошлая версия.
// Сервер с каждым ответом присылает свою версию; не совпала — приложение тихо перезагружается,
// когда это ничему не мешает: при открытии, возврате в приложение или смене вкладки.
let shownAt = Date.now(); // когда приложение открыли или вернулись в него
const assetV = (sel, attr) => (document.querySelector(sel)?.getAttribute(attr) || "").split("v=")[1] || "";
const APP_V = (() => { const js = assetV('script[src*="app.js?v="]', "src"), css = assetV('link[href*="app.css?v="]', "href"); return js && css ? `${js}.${css}` : ""; })();
let staleV = "";
function noteVersion(v) {
  if (!APP_V || !v || v === APP_V || staleV) return;
  staleV = v;
  if (Date.now() - shownAt < 5000) safeReload(); // только что открыли или вернулись — обновиться сразу
}
/** Перезагрузить на новую версию, если сейчас это ничему не мешает. true — перезагрузка пошла. */
function safeReload() {
  if (!staleV || sessionStorage.getItem("reloadedFor") === staleV) return false; // не по кругу
  if (!document.getElementById("sheetWrap")?.hidden) return false; // открыта шторка
  if ([...document.querySelectorAll("textarea, input")].some((x) => x.type !== "hidden" && x.type !== "checkbox" && x.value)) return false; // что-то набрано
  try { sessionStorage.setItem("reloadedFor", staleV); } catch {}
  (async () => {
    // Убрать из кэша прошлую страницу: иначе service worker снова отдаст её
    try { const c = await caches.open("shell-v1"); for (const k of await c.keys()) if (!new URL(k.url).searchParams.has("v")) await c.delete(k); } catch {}
    location.reload();
  })();
  return true;
}

async function api(path, opts = {}) {
  const init = { method: opts.method || (opts.body !== undefined ? "POST" : "GET"), headers: {} };
  if (opts.raw) { init.body = opts.raw; init.headers["Content-Type"] = opts.type || "application/octet-stream"; }
  else if (opts.body !== undefined) { init.body = JSON.stringify(opts.body); init.headers["Content-Type"] = "application/json"; }
  const r = await fetch(`api/${path}`, init);
  noteVersion(r.headers.get("X-App-V"));
  const j = await r.json().catch(() => ({}));
  if (r.status === 401 && MULTI && !path.startsWith("auth/")) { showGate(); throw new Error("Нужно войти"); }
  if (!r.ok) throw new Error(j.error || `Ошибка ${r.status}`);
  return j;
}

const tz = () => S.meta?.tz || "Europe/Moscow";
const fmt = (o) => new Intl.DateTimeFormat("ru-RU", { timeZone: tz(), ...o });
const hm = (iso) => fmt({ hour: "2-digit", minute: "2-digit" }).format(new Date(iso));
/** «21:07», «завтра 11:05» или «30 ноября, 14:05» — когда обновится лимит ИИ */
function waitLabel(iso) {
  const k = dayKey(new Date(iso)), today = dayKey(new Date());
  if (k === today) return hm(iso);
  if (k === dayKey(new Date(Date.now() + 86400000))) return `завтра ${hm(iso)}`;
  return `${fmt({ day: "numeric", month: "long" }).format(new Date(iso))}, ${hm(iso)}`;
}
// YYYY-MM-DD в часовом поясе владельца
const dayKey = (d) => fmt({ year: "numeric", month: "2-digit", day: "2-digit" }).format(d).split(".").reverse().join("-");
function dueLabel(iso) {
  const d = new Date(iso), now = new Date();
  const diff = Math.round((Date.parse(dayKey(d)) - Date.parse(dayKey(now))) / 864e5);
  const t = hm(iso), time = t === "23:59" || t === "00:00" ? "" : ` ${t}`;
  if (diff === 0) return `сегодня${time}`;
  if (diff === 1) return `завтра${time}`;
  if (diff === -1) return `вчера${time}`;
  if (diff > 1 && diff < 7) return fmt({ weekday: "short" }).format(d) + time;
  return fmt({ day: "numeric", month: "short" }).format(d) + time;
}
const projColor = (short) => {
  const i = (S.meta?.projects || []).findIndex((p) => p.short === short);
  return i < 0 ? "var(--gray)" : PALETTE[i % PALETTE.length];
};
const projName = (short) => (S.meta?.projects || []).find((p) => p.short === short)?.name || short || "Без проекта";
const uid = () => (crypto.randomUUID ? crypto.randomUUID() : String(Date.now()) + Math.random()).replace(/-/g, "").slice(0, 24);

let toastTimer;
function toast(html, ms = 3800) {
  const t = $("#toast");
  t.innerHTML = html;
  t.hidden = false;
  clearTimeout(toastTimer);
  toastTimer = setTimeout(() => (t.hidden = true), ms);
}
const fail = (e) => toast(`<b>Не получилось</b>${esc(e.message || e)}`);

// ---------- Шторка ----------
function openSheet(html) {
  $("#sheet").innerHTML = `<div class="grabber"></div>${html}`;
  $("#sheetWrap").hidden = false;
  $("#sheet").classList.remove("closing");
  $(".sheet-backdrop").classList.remove("closing");
}
function closeSheet() {
  const w = $("#sheetWrap");
  if (w.hidden) return;
  $("#sheet").classList.add("closing");
  $(".sheet-backdrop").classList.add("closing");
  setTimeout(() => (w.hidden = true), 210);
}
// Смахивание шторки вниз
(() => {
  let y0 = null, dy = 0;
  const sh = $("#sheet");
  sh.addEventListener("touchstart", (e) => { if (sh.scrollTop <= 0) { y0 = e.touches[0].clientY; dy = 0; } }, { passive: true });
  sh.addEventListener("touchmove", (e) => { if (y0 === null) return; dy = Math.max(0, e.touches[0].clientY - y0); sh.style.transform = `translateY(${dy}px)`; }, { passive: true });
  sh.addEventListener("touchend", () => { sh.style.transform = ""; if (y0 !== null && dy > 90) closeSheet(); y0 = null; });
})();

// ---------- Навигация ----------
function setTab(tab) {
  S.tab = tab;
  lsSet("tab", tab);
  document.querySelectorAll(".tab").forEach((b) => b.classList.toggle("on", b.dataset.tab === tab));
  const noCompose = tab === "more" || tab === "stats";
  $("#compose").hidden = noCompose;
  view.classList.toggle("no-compose", noCompose);
  render();
  load(tab);
}
const inflight = {};
function load(tab, force = false) {
  const k = `${tab}:${force ? 1 : 0}:${tab === "day" ? `${S.planMode}${S.weekOffset}${S.day}` : ""}`;
  if (inflight[k]) return inflight[k];
  return (inflight[k] = (async () => {
    try {
      if (MULTI && (tab === "now" || tab === "more")) refreshMe();
      if (tab === "now") {
        if (force || !S.now || S.stale.now) {
          const seq = S.nowSeq;
          const r = await api(`now${force ? "?refresh=1" : ""}`);
          if (seq === S.nowSeq) { S.now = r.now; S.stale.now = false; }
        }
      }
      if (tab === "tasks") { const r = await api("tasks"); S.tasks = r.tasks; S.templates = r.templates || []; }
      if (tab === "day" && S.planMode === "week") { const off = S.weekOffset, r = await api(`week?offset=${off}`); if (off === S.weekOffset) S.week = r; }
      if (tab === "day" && S.planMode === "day") { const day = S.day, r = await api(`today?day=${day}`); if (day === S.day) S.today = r; }
      if (tab === "stats") { const w = S.statsWeek, r = await api(`stats?week=${w}`); if (w === S.statsWeek) S.stats = r; }
      if (tab === "more") {
        const [p, c, push, ai, sc, off] = await Promise.all([api("pairs"), api("context"), api("push").catch(() => null), MULTI ? api("ai").catch(() => null) : null, api("schedules").catch(() => null), api("daysoff").catch(() => null)]);
        S.pairs = p.pairs; S.context = c; S.push = push; S.ai = ai; if (sc) S.scheds = sc.schedules; if (off) S.daysOff = off;
        S.pushSub = await currentSub();
      }
      if (tab !== "now") S.stale[tab] = false;
      saveCache();
      // Серия в шапке «Сейчас» и строка «сегодня N мин» живут на данных статистики
      if (S.tab === tab || (tab === "stats" && S.tab === "now" && S.now?.mode !== "pending")) render();
    } catch (e) { fail(e); } finally { delete inflight[k]; }
  })());
}

function render() {
  const r = { now: renderNow, tasks: renderTasks, day: renderPlan, stats: renderStats, more: renderMore }[S.tab];
  const html = r();
  // Вход в свой ИИ сброшен — просим войти снова прямо на главном экране
  view.innerHTML = MULTI && S.tab === "now" && S.me?.ai_status === "expired" ? html.replace("</header>", `</header>${aiLostBanner()}`) : html;
  if (S.tab === "now") startClock();
  input.placeholder = S.tab === "now" && S.now?.card?.t && S.now.mode !== "pending" && !S.now.work ? "Правка к задаче или новое дело…" : "Новая задача или уточнение…";
}

// Фоновые данные для соседних вкладок — переключение без ожидания
function prefetch() {
  for (const t of ["now", "tasks", "day", "stats"]) if (t !== S.tab && (S.stale[t] || !({ now: S.now, tasks: S.tasks, day: S.planMode === "week" ? S.week : S.today, stats: S.statsWeek === 0 ? S.stats : null })[t])) load(t);
}

function nav(title, sub, right = "") {
  return `<header class="nav"><div><h1>${esc(title)}</h1>${sub ? `<div class="sub">${esc(sub)}</div>` : ""}</div>${right}</header>`;
}

// ---------- «Сейчас» ----------
function renderNow() {
  const today = fmt({ weekday: "long", day: "numeric", month: "long" }).format(new Date());
  const refresh = `<button class="icon-btn ${S.busy ? "spin" : ""}" data-act="refreshNow" aria-label="Пересчитать">${I.refresh}</button>`;
  const plus = `<button class="icon-btn" data-act="ownTask" aria-label="Своя задача">${I.plus}</button>`;
  const working = !!S.now?.work && S.now.mode !== "pending";
  const head = nav("Сейчас", today[0].toUpperCase() + today.slice(1), `<div class="navbtns">${streakChip()}${working ? "" : plus}${S.now?.mode === "focus" || working ? "" : refresh}</div>`);
  const st = S.now;
  if (!st) return head + `<div class="skeleton"><div class="sk" style="width:30%"></div><div class="sk" style="height:26px;width:85%"></div><div class="sk" style="width:55%"></div><div class="sk" style="height:60px"></div></div>`;
  if (working) return head + renderWork();
  const c = st.card || {}, t = c.t;
  let h = head;
  if (c.prev) h += `<div class="banner green">${I.done}<span>${esc(c.prev)}</span></div>`;
  if (c.red) h += `<div class="banner red">${I.warn}<span>${esc(c.red.replace(/^⚠\s*/, ""))}</span></div>`;

  if (st.mode === "focus" && t) return h + renderFocus(c);
  // Лимит подписки ИИ: записи сохраняются как есть и разберутся, когда он обновится
  if (st.ai_wait) h += `<div class="banner wait"><span class="e">⏳</span><div class="grow">Лимит ИИ исчерпан до ${esc(waitLabel(st.ai_wait))}. Новые дела сохраняю как есть — разберу их, когда лимит обновится${st.ai_backlog ? ` (ждут: ${st.ai_backlog})` : ""}. Проверяю каждые 20 минут — вдруг обновится раньше.<div><button class="link wait-btn" data-act="aiRecheck" ${S.aiRecheck ? "disabled" : ""}>${S.aiRecheck ? "Проверяю…" : "Проверить сейчас"}</button></div></div></div>`;
  else if (st.ai_backlog) h += `<div class="banner wait"><span class="e">🧠</span><span>Разбираю записанное без ИИ: ${st.ai_backlog}…</span></div>`;
  // Выходной: спокойный экран; поработать можно — тогда карточка как обычно, с плашкой сверху
  if (st.off && st.mode !== "pending" && !par().length) {
    if (ls("offPeek", "") !== dayKey(new Date())) return h + offNow();
    h += `<div class="banner off"><span class="e">🌴</span><span class="grow">Сегодня выходной — работаешь по желанию</span><button class="link" data-act="offCancelToday">Отменить</button></div>`;
  }
  h += parBlock(false) + shelfBlock(false);
  if (st.mode === "pending") return h + renderPending(c);
  if ((c.m === "rec") && t) {
    if (c.win || c.note) h += `<div class="window">${I.clock}<span>${c.win ? `${c.win} мин свободно` : ""}${c.win && c.note ? " · " : ""}${esc(c.note || "")}</span></div>`;
    h += `<article class="hero ${S.busy ? "busy" : ""}">${S.busy ? `<div class="thinking">${I.activity}<span>Подбираю задачу…</span></div>` : ""}
      <div class="proj"><span class="dot" style="background:${projColor(t.p)}"></span>${esc(t.p ? projName(t.p) : "Без проекта")}</div>
      <h2>${esc(t.ti)}</h2>
      <div class="chips">
        <span class="chip">${I.clock}${t.min} мин</span>
        ${t.d ? `<span class="chip ${t.h ? "red" : "orange"}">${I.flag}до ${esc(t.d)}</span>` : ""}
        ${t.r ? `<span class="chip green">${I.repeat}регулярное</span>` : ""}
        ${t.f === 0 ? `<span class="chip indigo">часть — целиком не влезет</span>` : ""}
      </div>
      ${t.why ? `<div class="why">${I.sparkle}<span>${esc(t.why)}</span></div>` : ""}
      <div class="actions">
        <button class="btn primary" data-act="go" ${S.busy ? "disabled" : ""}>${I.play}Начать</button>
        ${t.r ? `<div class="btn-row">
          <button class="btn green-t" data-act="doneNow" ${S.busy ? "disabled" : ""}>${I.check}Уже сделал</button>
          <button class="btn tinted" data-act="notNow" ${S.busy ? "disabled" : ""}>Не сейчас</button></div>`
        : `<button class="btn tinted" data-act="notNow" ${S.busy ? "disabled" : ""}>Не сейчас</button>`}
      </div>
    </article>${workEntry()}`;
    if (c.alt?.length) {
      h += `<div class="section-h">Или</div><div class="group">${c.alt.map(([id, ti, min]) =>
        `<button class="row" data-act="alt" data-id="${id}" ${S.busy ? "disabled" : ""}><div class="grow t">${esc(ti)}</div><span class="val">${min} мин</span>${I.chev}</button>`).join("")}</div>`;
    }
    return h;
  }
  if (c.m === "brk") return h + `<div class="empty"><div class="big" style="background:color-mix(in srgb,var(--orange) 16%,transparent)">☕</div><h2>Перерыв 15 минут</h2><p>Лёгких задач нет. Вода, пройтись, без экрана.</p><button class="btn primary" data-act="refreshNow">Я готов</button></div>`;
  return h + `<div class="empty"><div class="big" style="background:color-mix(in srgb,var(--green) 15%,transparent);color:var(--green)">${I.check.replace("<svg", '<svg style="width:40px;height:40px"')}</div><h2>Всё разобрано</h2><p>${esc(c.note || "Напиши или надиктуй новую задачу внизу.")}</p>
    <button class="btn tinted" data-act="workStart">${I.clock}Я работаю</button></div>`;
}

// Мгновенный переход: ответ сервера ещё в пути
function renderPending(c) {
  const t = c.t;
  return `<article class="hero pending">
    ${t?.ti ? `<div class="proj"><span class="dot" style="background:${projColor(t.p)}"></span>${esc(t.p ? projName(t.p) : "Задача")}</div><h2>${esc(t.ti)}</h2>
      ${t.min ? `<div class="chips"><span class="chip">${I.clock}${t.min} мин</span></div>` : ""}`
      : `<div class="sk" style="width:30%"></div><div class="sk" style="height:26px;width:85%"></div><div class="sk" style="width:45%;margin-bottom:18px"></div>`}
    <div class="step"><div class="txt think">${I.activity}<span>${esc(c.msg || "Подбираю задачу…")}</span></div></div>
  </article>`;
}

// Отработано секунд: на паузе время стоит
const workedSec = (st) => (st?.card?.s ? Math.max(0, Math.floor((st.paused_at || nowSec()) - st.card.s)) : 0);

function renderFocus(c) {
  const t = c.t, paused = !!S.now.paused_at;
  return `<section class="focus ${paused ? "paused" : ""} ${par().length ? "compact" : ""}">
    <div class="ring"><svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52"/><circle class="bar" id="ringBar" cx="60" cy="60" r="52" stroke-dasharray="326.7" stroke-dashoffset="326.7"/></svg>
      <div class="mid"><div class="clock" id="clock">0:00</div><div class="of" id="clockOf">${paused ? "пауза" : `из ~${t.min} мин`}</div></div></div>
    <h2>${esc(t.ti)}</h2>
    <div class="focus-btns"><button class="pause-btn" data-act="pause">${I.pause}Пауза</button>
      <button class="pause-btn" data-act="aside">${I.plus}Параллельно</button></div>
    ${statsNow() ? `<div class="today-f" id="todayF"></div>` : ""}
    <div class="tiles">
      <button class="tile done" data-act="fin" data-r="done"><span class="ic">${I.check}</span>Готово</button>
      <button class="tile" data-act="fin" data-r="part"><span class="ic" style="background:var(--blue)">${I.half}</span>Частично</button>
      <button class="tile" data-act="fin" data-r="stuck"><span class="ic" style="background:var(--orange)">${I.wall}</span>Застрял</button>
      <button class="tile" data-act="fin" data-r="abort"><span class="ic" style="background:var(--red)">${I.xmark}</span>Прервал</button>
    </div></section>${parBlock(true)}${shelfBlock(true)}`;
}

// Задачи на паузе: на карточке — «Продолжить», во время работы — «Перейти» (текущая сама встанет на паузу)
const shelf = () => S.now?.shelf || [];
// Идут параллельно: своё время у каждой, ⏸ и ✓ прямо в строке; нажатие — открыть её таймер (остальные идут дальше)
const par = () => S.now?.par || [];
const clockText = (sec) => {
  sec = Math.max(0, sec);
  const m = Math.floor(sec / 60), s = sec % 60, h = Math.floor(m / 60);
  return h ? `${h}:${String(m % 60).padStart(2, "0")}:${String(s).padStart(2, "0")}` : `${m}:${String(s).padStart(2, "0")}`;
};
function parBlock(inFocus) {
  const xs = par().filter((x) => !(inFocus && x.id === S.now?.task_id));
  if (!xs.length) return "";
  return `<div class="section-h">${inFocus ? "Идут параллельно" : "Идут сейчас"}</div><div class="group shelf par">${xs.map((x) => `<div class="row" role="button" data-act="front" data-id="${x.id}">
      <span class="live-dot"></span>
      <div class="grow"><div class="t">${esc(x.ti)}</div><div class="s"><span class="dot" style="background:${projColor(x.p)}"></span><span>${esc(x.p ? projName(x.p) : "Без проекта")} · <b class="pclock" data-since="${x.s}">${clockText(nowSec() - x.s)}</b>${x.min ? ` из ~${hmin(x.min)}` : ""}</span></div></div>
      <button class="mini-btn" data-act="parPause" data-id="${x.id}" aria-label="Пауза" ${S.busy ? "disabled" : ""}>${I.pause}</button>
      <button class="mini-btn green" data-act="parDone" data-id="${x.id}" aria-label="Готово" ${S.busy ? "disabled" : ""}>${I.check}</button></div>`).join("")}</div>
    <div class="footnote">${inFocus ? "Нажми на задачу — откроешь её таймер, эта тоже продолжит идти." : "Таймеры идут. Нажми на задачу, чтобы открыть её, или начни ещё одну."}</div>`;
}

const workedLabel = (sec) => (sec < 60 ? "меньше минуты" : hmin(Math.round(sec / 60)));
function shelfBlock(inFocus) {
  const xs = shelf().filter((x) => !(inFocus && x.id === S.now?.task_id));
  if (!xs.length) return "";
  return `<div class="section-h">На паузе</div><div class="group shelf">${xs.map((x) => `<button class="row" data-act="resume" data-id="${x.id}" ${S.busy ? "disabled" : ""}>
      <div class="grow"><div class="t">${esc(x.ti)}</div><div class="s"><span class="dot" style="background:${projColor(x.p)}"></span><span>${esc(x.p ? projName(x.p) : "Без проекта")} · ${workedLabel(x.worked)}${x.min ? ` из ~${hmin(x.min)}` : ""}</span></div></div>
      <span class="play-btn" aria-label="${inFocus ? "Перейти" : "Продолжить"}">${I.play}</span></button>`).join("")}</div>
    ${inFocus ? `<div class="footnote">Нажми на задачу — перейдёшь к ней, а эта встанет на паузу.</div>` : ""}`;
}

let clockTimer;
function startClock() {
  clearInterval(clockTimer);
  const st = S.now;
  const focus = st?.mode === "focus" && !!st.card?.s;
  const work = !!st?.work && st.mode !== "pending";
  if (!focus && !work && !par().length) return;
  const tick = () => {
    const ps = document.querySelectorAll("[data-since]");
    ps.forEach((x) => (x.textContent = clockText(nowSec() - +x.dataset.since)));
    const el = $("#clock"), bar = $("#ringBar");
    if (work) {
      if (!el) return clearInterval(clockTimer);
      const sec = workSec(st.work), f = todayFocus();
      el.textContent = clockText(sec);
      // Кольцо — путь к цели дня; без статистики — круг за час
      const p = f ? Math.min(1, f.min / Math.max(1, f.goal)) : (sec % 3600) / 3600;
      bar.style.strokeDashoffset = String(326.7 * (1 - p));
      bar.classList.toggle("met", !!f && f.min >= f.goal);
      const tf = $("#todayF");
      if (tf && f) tf.innerHTML = f.min >= f.goal ? `<span class="fl on">🔥</span>Сегодня ${hmin(f.min)} — цель дня есть` : `<span class="fl">🔥</span>Сегодня ${hmin(f.min)} из ${hmin(f.goal)} · ещё ${hmin(f.goal - f.min)}`;
      return;
    }
    if (!focus || !el) { if (!ps.length && !el) clearInterval(clockTimer); return; }
    const sec = workedSec(st);
    el.textContent = clockText(sec);
    const total = Math.max(1, st.card.t.min * 60), p = Math.min(1, sec / total);
    bar.style.strokeDashoffset = String(326.7 * (1 - p)); // дольше оценки — кольцо полное, того же цвета
    const tf = $("#todayF"), f = todayFocus();
    if (tf && f) tf.innerHTML = f.min >= f.goal ? `<span class="fl on">🔥</span>Сегодня ${hmin(f.min)} — цель дня есть` : `<span class="fl">🔥</span>Сегодня ${hmin(f.min)} из ${hmin(f.goal)} · ещё ${hmin(f.goal - f.min)}`;
  };
  tick();
  clockTimer = setInterval(tick, 1000);
}

// Действия на карточке: экран меняется сразу (оптимистично), сервер подтверждает в фоне.
// Запросы идут строго по очереди, чтобы «Начать» → «Готово» не обогнали друг друга.
let actionQ = Promise.resolve();
function queue(run) {
  const p = actionQ.then(run, run);
  actionQ = p.catch(() => {});
  return p;
}

function nowAction(code, optimistic) {
  if (S.busy) return;
  const before = S.now, seq = ++S.nowSeq;
  if (optimistic) S.now = optimistic; else S.busy = true;
  render();
  return queue(async () => {
    try {
      const r = await api("now/action", { body: { code, key: uid() } });
      if (seq === S.nowSeq) {
        if (!r.ok) toast(`<b>Карточка устарела</b>${esc(r.error || "")} — пересчитал`);
        // Таймер уже идёт с момента нажатия — не прыгаем на секунду назад
        const keepStart = r.ok && optimistic?.mode === "focus" && r.now?.mode === "focus" && r.now.task_id === optimistic.task_id;
        S.now = keepStart ? { ...r.now, started_at: optimistic.started_at, card: { ...r.now.card, s: optimistic.card.s } } : r.now;
      }
      if (r.why) toast(`<b>Почему именно это</b>${esc(r.why)}`, 6000);
      if (r.prev && r.now?.mode === "focus" && !r.cheer) toast(`<b>${esc(r.prev)}</b>Дальше на экране — «${esc(r.now.card?.t?.ti || "")}», её таймер идёт`, 3800);
      cheerToast(r);
      if (code.startsWith("fin:") || code.startsWith("go:") || code.startsWith("pri:")) setTimeout(() => load("stats"), 300);
      return r;
    } catch (e) {
      if (seq === S.nowSeq) S.now = before;
      fail(e);
    } finally {
      if (seq === S.nowSeq) { S.busy = false; render(); saveCache(); }
      invalidate("tasks", "day", "stats");
    }
  });
}

const nowSec = () => Math.floor(Date.now() / 1000);
const pendingNow = (card) => ({ mode: "pending", rec_id: S.now?.rec_id ?? null, task_id: null, card, at: new Date().toISOString(), shelf: shelf(), par: par() });

function goOptimistic() {
  const st = S.now, t = st.card.t, s = nowSec();
  return {
    mode: "focus", rec_id: st.rec_id, task_id: t.id, started_at: s, at: new Date().toISOString(),
    card: { v: 1, m: "focus", s, t: { id: t.id, ti: t.ti, p: t.p, min: t.min } }, shelf: shelf().filter((x) => x.id !== t.id), par: par(),
  };
}

function finLabel(r) {
  const label = { done: "Готово", part: "Частично", stuck: "Застрял", abort: "Прервано" }[r];
  const min = S.now?.card?.s ? Math.max(1, Math.round(workedSec(S.now) / 60)) : null;
  return min ? `${label} · ${min} мин` : label;
}

// Действия с паузой и своей задачей: экран меняется сразу, сервер подтверждает в фоне (как nowAction)
// Таймер на экране уже идёт по часам телефона — от ответа берём всё, кроме времени старта той же задачи
const keepClock = (r) => {
  const cur = S.now;
  return r.now && cur?.mode === "focus" && r.now.mode === "focus" && r.now.task_id === cur.task_id && cur.card?.s
    ? { ...r.now, started_at: cur.started_at, card: { ...r.now.card, s: cur.card.s } } : r.now;
};
function nowCall(path, body, optimistic, keep = keepClock) {
  if (S.busy) return;
  const before = S.now, seq = ++S.nowSeq;
  S.now = optimistic; render(); saveCache();
  return queue(async () => {
    try {
      const r = await api(path, { body });
      if (seq === S.nowSeq) {
        if (!r.ok) toast(`<b>Не вышло</b>${esc(r.error || "")}`);
        S.now = keep ? keep(r) : r.now;
      }
      return r;
    } catch (e) {
      if (seq === S.nowSeq) S.now = before;
      fail(e);
    } finally {
      if (seq === S.nowSeq) { render(); saveCache(); }
      invalidate("tasks", "day", "stats");
      setTimeout(() => load("stats"), 300);
    }
  });
}

// Идущая задача — как запись «На паузе» (до ответа сервера)
function shelfItem(st) {
  const t = st.card.t;
  return { id: t.id, ti: t.ti, p: t.p, min: t.min, worked: workedSec(st), at: nowSec() };
}

// «Пауза»: задача встаёт в «На паузе» со своим временем, на экране — карточка: продолжить её или взять другую
function pauseNow() {
  const st = S.now;
  if (st?.mode !== "focus" || !st.card?.t) return;
  const x = shelfItem(st);
  nowCall("now/pause", { on: true }, { ...pendingNow({ msg: "Пауза — подбираю, чем заняться…" }), shelf: [x, ...shelf().filter((y) => y.id !== x.id)] });
}

// «Продолжить» / «Перейти»: время задачи идёт дальше с того же места, текущая встаёт на паузу
function resumeTask(id) {
  const st = S.now, x = shelf().find((y) => y.id === id);
  if (!x) return;
  let rest = shelf().filter((y) => y.id !== id);
  if (st?.mode === "focus" && st.card?.t) rest = [shelfItem(st), ...rest.filter((y) => y.id !== st.card.t.id)];
  const s = nowSec() - x.worked;
  const next = { mode: "focus", rec_id: null, task_id: id, started_at: s, at: new Date().toISOString(), card: { v: 1, m: "focus", s, t: { id, ti: x.ti, p: x.p, min: x.min } }, shelf: rest };
  nowCall("now/resume", { id }, next);
}

// «+»: своё дело прямо сейчас — название, проект, примерное время, и таймер пошёл
const OWN_MIN = [[15, "15 мин"], [30, "30 мин"], [45, "45 мин"], [60, "1 ч"], [90, "1,5 ч"], [120, "2 ч"]];
const own = { p: null, min: 30, keep: false, skip: null };
function ownSheet(skip = null) {
  own.skip = skip;
  const projects = S.meta?.projects || [];
  own.p = projects.some((x) => x.short === ls("ownProj", "")) ? ls("ownProj", "") : null;
  own.min = 30;
  own.keep = ls("ownKeep", "0") === "1";
  const running = S.now?.mode === "focus" && S.now.card?.t;
  openSheet(`<div class="sheet-top"><h3>Своя задача</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <input class="field" id="ownTitle" type="text" placeholder="Что будешь делать?" maxlength="200" enterkeyhint="go" autocomplete="off" autocapitalize="sentences">
    <button class="link work-alt" data-act="workFromOwn">${I.clock}Не хочу называть — просто «Я работаю»</button>
    <div class="section-h">Проект</div>
    <div class="picks">${[{ short: null, name: "Без проекта" }, ...projects].map((x) =>
      `<button class="pick ${own.p === x.short ? "on" : ""}" data-act="ownProj" data-p="${esc(x.short || "")}"><span class="dot" style="background:${projColor(x.short)}"></span>${esc(x.name)}</button>`).join("")}</div>
    <div class="section-h">Примерно</div>
    <div class="segmented own-min">${OWN_MIN.map(([m, l]) => `<button class="${own.min === m ? "on" : ""}" data-act="ownMin" data-m="${m}">${l}</button>`).join("")}</div>
    ${running ? `<div class="section-h">«${esc(running.ti.length > 34 ? running.ti.slice(0, 33) + "…" : running.ti)}»</div>
    <div class="segmented own-keep">${[["0", "На паузу"], ["1", "Пусть тоже идёт"]].map(([k, l]) => `<button class="${(own.keep ? "1" : "0") === k ? "on" : ""}" data-act="ownKeep" data-k="${k}">${l}</button>`).join("")}</div>` : ""}
    <button class="btn primary" data-act="ownGo">${I.play}Начать сейчас</button>
    <div class="footnote">${par().length && !running ? "Идущие задачи продолжат идти. " : ""}Время запишется в статистику по выбранному проекту.</div>`);
  // Фокус прямо в нажатии: иначе iPhone не покажет клавиатуру
  $("#ownTitle").focus({ preventScroll: true });
}
function ownPick(attr, val) {
  const key = { ownProj: "p", ownMin: "m", ownKeep: "k" }[attr];
  document.querySelectorAll(`[data-act="${attr}"]`).forEach((b) => b.classList.toggle("on", b.dataset[key] === String(val ?? "")));
}
function ownGo() {
  const el = $("#ownTitle"), title = el?.value.trim();
  if (!title) { el?.focus(); el?.classList.add("shake"); setTimeout(() => el?.classList.remove("shake"), 400); return; }
  lsSet("ownProj", own.p || ""); lsSet("ownKeep", own.keep ? "1" : "0");
  el.blur();
  closeSheet();
  // Идущая задача — на паузу или дальше параллельно
  const st = S.now, running = st?.mode === "focus" && st.card?.t, keep = !!(running && own.keep);
  const opt = pendingNow({ t: { ti: title, p: own.p, min: own.min }, msg: "Запускаю таймер…" });
  if (running && keep) opt.par = [runningItem(st), ...par().filter((y) => y.id !== st.card.t.id)];
  if (running && !keep) opt.shelf = [shelfItem(st), ...shelf().filter((y) => y.id !== st.card.t.id)];
  const skip = own.skip && S.now?.mode !== "focus" && S.now?.card?.t?.id === own.skip ? own.skip : undefined;
  own.skip = null;
  nowCall("now/start", { title, project: own.p, estimate_min: own.min, parallel: keep, key: uid(), ...(skip ? { skip } : {}) }, opt);
}

// Идущая задача как строка «Идут параллельно» (до ответа сервера)
const runningItem = (st) => ({ id: st.card.t.id, ti: st.card.t.ti, p: st.card.t.p, min: st.card.t.min, s: nowSec() - workedSec(st) });

// «Параллельно»: эта задача идёт дальше, на экране — карточка, чтобы взять ещё одну
function asideNow() {
  const st = S.now;
  if (st?.mode !== "focus" || !st.card?.t) return;
  const x = runningItem(st);
  nowCall("now/aside", {}, { ...pendingNow({ msg: "Эта идёт дальше — подбираю ещё одну…" }), par: [x, ...par().filter((y) => y.id !== x.id)] });
}

// Открыть таймер задачи, идущей параллельно; та, что была на экране, тоже идёт
function frontTask(id) {
  const st = S.now, x = par().find((y) => y.id === id);
  if (!x) return;
  let rest = par().filter((y) => y.id !== id);
  if (st?.mode === "focus" && st.card?.t) rest = [runningItem(st), ...rest.filter((y) => y.id !== st.card.t.id)];
  const next = { mode: "focus", rec_id: null, task_id: id, started_at: x.s, at: new Date().toISOString(), card: { v: 1, m: "focus", s: x.s, t: { id, ti: x.ti, p: x.p, min: x.min } }, shelf: shelf(), par: rest };
  nowCall("now/front", { id }, next);
  view.scrollTo(0, 0);
}

// ⏸ у параллельной задачи: она встаёт на паузу, экран не меняется
function parPause(id) {
  const x = par().find((y) => y.id === id);
  if (!x || !S.now) return;
  const item = { id, ti: x.ti, p: x.p, min: x.min, worked: nowSec() - x.s, at: nowSec() };
  nowCall("now/pause", { on: true, id }, { ...S.now, par: par().filter((y) => y.id !== id), shelf: [item, ...shelf().filter((y) => y.id !== id)] });
}

// ✓ у параллельной задачи: готово, время записано, экран не меняется
async function parDone(id) {
  const x = par().find((y) => y.id === id);
  if (!x || !S.now) return;
  const min = Math.max(1, Math.round((nowSec() - x.s) / 60));
  const r = await nowCall("now/action", { code: `fin:${id}:done`, key: uid() }, { ...S.now, par: par().filter((y) => y.id !== id) });
  if (r?.ok && !cheerToast(r, x.ti)) toast(`<b>Готово · ${hmin(min)}</b>${esc(x.ti)}`, 2600);
}

// ---------- «Я работаю» ----------
// Просто таймер, без задачи: делаешь сразу много всего, ничего не выбираешь заранее.
// «Закончил» — отмечаешь, что успел: проекты, старые задачи, новые дела. Время делится между ними поровну.
const workSec = (w) => (w ? Math.max(0, (w.p || nowSec()) - w.s) : 0);
const WORK_MAX = 960;

function workEntry() {
  return `<div class="group work-entry"><button class="row" data-act="workStart" ${S.busy ? "disabled" : ""}>
    <span class="wk-ic">${I.clock}</span>
    <div class="grow"><div class="t">Я работаю</div><div class="s">Просто таймер — что сделал, отметишь в конце</div></div>${I.chev}</button></div>`;
}

function renderWork() {
  const w = S.now.work, paused = !!w.p, n = shelf().length;
  return `<section class="focus work ${paused ? "paused" : ""}">
    <div class="ring"><svg viewBox="0 0 120 120"><circle class="track" cx="60" cy="60" r="52"/><circle class="bar" id="ringBar" cx="60" cy="60" r="52" stroke-dasharray="326.7" stroke-dashoffset="326.7"/></svg>
      <div class="mid"><div class="clock" id="clock">${clockText(workSec(w))}</div><div class="of" id="clockOf">${paused ? "пауза" : `с ${hm(new Date(w.since * 1000).toISOString())}`}</div></div></div>
    <h2>Я работаю</h2>
    <p class="work-sub">Делай что угодно, хоть всё сразу. Закончишь — отметишь, что успел.</p>
    <div class="focus-btns"><button class="pause-btn" data-act="workPause">${paused ? `${I.play}Продолжить` : `${I.pause}Пауза`}</button></div>
    ${statsNow() ? `<div class="today-f" id="todayF"></div>` : ""}
    <button class="btn green work-done" data-act="workFinish">${I.check}Закончил</button>
    ${n ? `<div class="footnote">На паузе ${n} ${plural(n, "задача", "задачи", "задач")} — вернёшься к ${n === 1 ? "ней" : "ним"} после.</div>` : ""}
  </section>`;
}

// Таймер уже идёт по часам телефона — от ответа берём всё, кроме начала (если это та же работа)
const keepWork = (r) => {
  const cur = S.now?.work, w = r.now?.work;
  return cur && w && Math.abs(w.since - cur.since) < 30 ? { ...r.now, work: { ...w, s: cur.s, since: cur.since } } : r.now;
};

function workStart() {
  if (S.now?.work) return;
  const st = S.now, s = nowSec();
  // Идущие таймеры задач — на паузу: время теперь у общей работы
  let next = shelf();
  if (st?.mode === "focus" && st.card?.t) next = [shelfItem(st), ...next.filter((y) => y.id !== st.card.t.id)];
  for (const x of par()) next = [{ id: x.id, ti: x.ti, p: x.p, min: x.min, worked: nowSec() - x.s, at: s }, ...next.filter((y) => y.id !== x.id)];
  const opt = { mode: "empty", rec_id: null, task_id: null, card: { v: 1, m: "empty" }, at: new Date(0).toISOString(), shelf: next, par: [], work: { s, since: s, p: null } };
  nowCall("work/start", {}, opt, keepWork);
  view.scrollTo(0, 0);
}

function workPause() {
  const w = S.now?.work;
  if (!w) return;
  const t = nowSec(), on = !w.p;
  const next = on ? { ...w, p: t } : { ...w, s: w.s + Math.max(0, t - w.p), p: null };
  nowCall("work/pause", { on }, { ...S.now, work: next }, keepWork);
}

// Итог: что успел
const W = { key: "", min: 0, worked: 0, end: 0, tasks: null, sel: new Map(), projects: new Set(), added: [], q: "", drop: false };

function workFinishSheet() {
  const w = S.now?.work;
  if (!w) return;
  const sec = workSec(w);
  Object.assign(W, { key: uid(), worked: sec, min: Math.max(1, Math.min(WORK_MAX, Math.round(sec / 60))), end: w.p || nowSec(), tasks: null, sel: new Map(), projects: new Set(), added: [], q: "", drop: false });
  const projects = S.meta?.projects || [];
  openSheet(`<div class="sheet-top"><h3>Что успел?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <div class="stepper"><button class="icon-btn" data-act="wkStep" data-d="-5" aria-label="Меньше на 5 минут">−</button>
      <div class="sv"><div id="wkMin">${hmin(W.min)}</div><div class="s" id="wkSpan">${wkSpan()}</div></div>
      <button class="icon-btn" data-act="wkStep" data-d="5" aria-label="Больше на 5 минут">+</button></div>
    ${sec > 12 * 3600 ? `<div class="footnote wk-warn">Таймер шёл больше 12 часов — наверное, забыл остановить. Поправь время.</div>` : ""}
    ${projects.length ? `<div class="section-h">Над чем работал</div>
    <div class="picks" id="wkProjects">${projects.map((x) => `<button class="pick" data-act="wkProj" data-p="${esc(x.short)}"><span class="dot" style="background:${projColor(x.short)}"></span>${esc(x.name)}</button>`).join("")}</div>` : ""}
    <div class="section-h">Что сделал</div>
    <div class="wk-add"><input class="field" id="wkNew" type="text" placeholder="Новое — что ещё сделал?" maxlength="200" enterkeyhint="done" autocomplete="off" autocapitalize="sentences">
      <button class="icon-btn" data-act="wkAdd" aria-label="Добавить">${I.plus}</button></div>
    <input class="field wk-q" id="wkQ" type="search" placeholder="Найти задачу" autocomplete="off" enterkeyhint="search" hidden>
    <div id="wkList">${wkListHtml()}</div>
    <div class="footnote" id="wkSum">${wkSummary()}</div>
    <div style="height:14px"></div>
    <button class="btn primary" data-act="wkSave">Сохранить</button>
    <div style="height:10px"></div>
    <button class="btn red-t" data-act="wkDrop" id="wkDrop">Не записывать это время</button>`);
  $("#wkNew").addEventListener("keydown", (e) => { if (e.key === "Enter") { e.preventDefault(); wkAdd(); } });
  $("#wkQ").addEventListener("input", (e) => { W.q = e.target.value; wkRefresh(); });
  $("#wkList").addEventListener("change", (e) => {
    const sel = e.target.closest?.(".wk-proj");
    if (sel && W.added[+sel.dataset.i]) { W.added[+sel.dataset.i].project = sel.value || null; wkRefresh(false); }
  });
  const key = W.key;
  api("work/options").then((r) => {
    if (W.key !== key) return;
    W.tasks = r.tasks;
    // Отмечено «Готово» за время работы, но без времени, — скорее всего, над этим и работал
    for (const t of r.tasks) if (t.done_during && !t.timed) W.sel.set(t.id, true);
    const q = $("#wkQ");
    if (q) q.hidden = r.tasks.length <= 8;
    wkRefresh();
  }).catch((e) => { if (W.key === key) { W.tasks = []; wkRefresh(); } fail(e); });
}

const wkSpan = () => `с ${hm(new Date((W.end - W.min * 60) * 1000).toISOString())} до ${hm(new Date(W.end * 1000).toISOString())}`;
const wkStateBtn = (done, attrs) => `<button class="wk-state ${done ? "done" : ""}" data-act="wkState" ${attrs}>${done ? "готово" : "не закончил"}</button>`;

function wkTaskRow(t) {
  const on = W.sel.has(t.id);
  const meta = [t.done_during ? (t.timed ? "уже отмечено со временем" : "отмечено «Готово»") : null, t.status === "inbox" ? "во входящих" : t.status === "waiting" ? "жду ответа" : null, t.regular ? "регулярное" : null].filter(Boolean).join(" · ");
  return `<div class="row wk-row ${on ? "on" : ""}" role="button" data-act="wkTask" data-id="${t.id}">
    <span class="check ${on ? "on" : ""}">${I.check}</span>
    <div class="grow"><div class="t">${esc(t.title)}</div>${meta ? `<div class="s">${esc(meta)}</div>` : ""}</div>
    ${on && !t.done_during ? wkStateBtn(W.sel.get(t.id), `data-id="${t.id}"`) : ""}</div>`;
}

function wkAddedRow(a, i) {
  const projects = S.meta?.projects || [];
  return `<div class="row wk-row on">
    <span class="check on">${I.check}</span>
    <div class="grow"><div class="t">${esc(a.title)}</div>
      ${projects.length ? `<select class="wk-proj" data-i="${i}" aria-label="Проект">${[{ short: "", name: "Без проекта" }, ...projects].map((p) => `<option value="${esc(p.short)}" ${(a.project || "") === p.short ? "selected" : ""}>${esc(p.name)}</option>`).join("")}</select>` : ""}</div>
    ${wkStateBtn(a.done, `data-i="${i}"`)}
    <button class="mini-btn" data-act="wkDel" data-i="${i}" aria-label="Убрать">${I.xmark}</button></div>`;
}

function wkListHtml() {
  let h = W.added.length ? `<div class="group wk-group">${W.added.map(wkAddedRow).join("")}</div>` : "";
  if (!W.tasks) return h + `<div class="skeleton"><div class="sk"></div><div class="sk" style="width:70%"></div></div>`;
  const q = W.q.trim().toLowerCase();
  const match = (t) => !q || t.title.toLowerCase().includes(q) || (t.project && (t.project.toLowerCase().includes(q) || projName(t.project).toLowerCase().includes(q)));
  const during = W.tasks.filter((t) => t.done_during && match(t)), rest = W.tasks.filter((t) => !t.done_during && match(t));
  if (during.length) h += `<div class="section-h">Отмечено за это время</div><div class="group wk-group">${during.map(wkTaskRow).join("")}</div>`;
  // По проектам; отмеченные проекты — сверху
  const order = (S.meta?.projects || []).map((p) => p.short);
  const rank = (k) => (W.projects.has(k) ? 0 : 1000) + (order.indexOf(k) + 1 || 999);
  const groups = new Map();
  for (const t of rest) { const k = t.project || "—"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  for (const k of [...groups.keys()].sort((a, b) => rank(a) - rank(b))) {
    h += `<div class="section-h proj-h"><span class="dot" style="background:${projColor(k === "—" ? null : k)}"></span>${esc(k === "—" ? "Без проекта" : projName(k))}</div><div class="group wk-group">${groups.get(k).map(wkTaskRow).join("")}</div>`;
  }
  if (!during.length && !rest.length) h += `<div class="group"><div class="row"><div class="grow" style="color:var(--label2)">${W.tasks.length ? "Ничего не нашлось" : "Задач в работе нет — напиши, что сделал, строкой выше"}</div></div></div>`;
  return h;
}

/** Доли, как их посчитает сервер: задачи, новые дела, проекты без выбранной в них задачи */
function wkItems() {
  const byId = new Map((W.tasks || []).map((t) => [t.id, t]));
  const items = [];
  for (const [id] of W.sel) { const t = byId.get(id); if (t) items.push({ label: t.title, project: t.project }); }
  for (const a of W.added) items.push({ label: a.title, project: a.project });
  const covered = new Set(items.map((x) => x.project).filter(Boolean));
  for (const p of W.projects) if (!covered.has(p)) items.push({ label: projName(p), project: p });
  return items;
}

function wkSummary() {
  const items = wkItems(), n = items.length;
  if (!n) return `Ничего не выбрано — запишу ${hmin(W.min)} просто как работу. Отметь проекты или дела, чтобы время легло на них.`;
  if (n === 1) return `Всё время — на «${esc(items[0].label)}».`;
  const per = Math.floor(W.min / n);
  return `Поделю поровну: ${n} ${plural(n, "доля", "доли", "долей")} ${per ? `примерно по ${hmin(per)}` : "меньше чем по минуте"}. Поправить можно потом в «Статистике».`;
}

function wkRefresh(list = true) {
  if (list) { const l = $("#wkList"); if (l) l.innerHTML = wkListHtml(); }
  const sm = $("#wkSum");
  if (sm) sm.innerHTML = wkSummary();
}

function wkAdd() {
  const el = $("#wkNew"), title = el?.value.trim();
  if (!title) { el?.focus(); el?.classList.add("shake"); setTimeout(() => el?.classList.remove("shake"), 400); return; }
  W.added.push({ title, project: W.projects.size === 1 ? [...W.projects][0] : null, done: true });
  el.value = "";
  wkRefresh();
}

function wkStep(d) {
  const m = W.min;
  W.min = Math.max(1, Math.min(WORK_MAX, d < 0 && m <= 5 ? m - 1 : Math.round((m + d) / 5) * 5 || 1));
  $("#wkMin").textContent = hmin(W.min);
  $("#wkSpan").textContent = wkSpan();
  wkRefresh(false);
}

async function wkSave() {
  if ($("#wkNew")?.value.trim()) wkAdd(); // написал, но не нажал «+»
  const items = wkItems(), min = W.min;
  const body = {
    key: W.key, min, projects: [...W.projects], tasks: [...W.sel].map(([id, done]) => ({ id, done })),
    added: W.added.map((a) => ({ title: a.title, project: a.project || null, done: a.done })),
  };
  closeSheet();
  const opt = { ...pendingNow({ prev: `Записал · ${hmin(min)}`, msg: "Подбираю, что дальше…" }), work: null };
  const r = await nowCall("work/finish", body, opt, (x) => x.now);
  if (!r?.ok || r.duplicate) return;
  const done = r.logged?.done || 0;
  const bits = [items.length ? `${items.length} ${plural(items.length, "доля", "доли", "долей")}` : "просто работа", done ? `сделано: ${done}` : null].filter(Boolean).join(" · ");
  if (!cheerToast(r, bits)) toast(`<b>Записал ${hmin(min)}</b>${esc(bits)}`, 3200);
}

function wkDrop() {
  if (!W.drop) {
    W.drop = true;
    const b = $("#wkDrop");
    if (b) b.textContent = `Точно не записывать ${hmin(W.min)}?`;
    return;
  }
  closeSheet();
  nowCall("work/drop", {}, { ...pendingNow({ msg: "Подбираю задачу…" }), work: null }, (x) => x.now);
  toast("<b>Не записал</b>Таймер работы сброшен", 2200);
}


// ---------- «Застрял» ----------
function stuckSheet() {
  const t = S.now?.card?.t;
  if (!t) return;
  openSheet(`<div class="sheet-top"><h3>Что мешает?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <div class="stuck">
      <button class="row" data-act="unstick" data-m="step"><span class="e">🪜</span><div class="grow"><div class="t">Не понимаю, с чего начать</div><div class="s">Придумаю маленькое дело на 10 минут</div></div>${I.chev}</button>
      <button class="row" data-act="unstick" data-m="split"><span class="e">✂️</span><div class="grow"><div class="t">Слишком большая</div><div class="s">Разобью на 2–5 подзадач по порядку</div></div>${I.chev}</button>
      <button class="row" data-act="unstick" data-m="wait"><span class="e">📨</span><div class="grow"><div class="t">Жду кого-то или чего-то</div><div class="s">Уберу в «Жду», напомню через 2 дня</div></div>${I.chev}</button>
      <button class="row" data-act="stuckOwn"><span class="e">✍️</span><div class="grow"><div class="t">Опишу сам</div><div class="s">Скажи, что мешает, — предложу выход</div></div>${I.chev}</button>
    </div>
    <div style="height:12px"></div>
    <button class="btn gray" data-act="stuckPlain">Просто вернуться к ней позже</button>
    <div class="footnote">Время работы записывается в любом случае. «Позже» — задача вернётся в «Сейчас» через час.</div>`);
}

function unstick(mode, note) {
  const st = S.now, t = st?.card?.t;
  if (!t) return;
  closeSheet();
  const seq = ++S.nowSeq, before = st;
  const msg = { step: "Придумываю, с чего начать…", split: "Разбиваю на части…", wait: "Убираю в «Жду»…", auto: "Думаю, как сдвинуться…" }[mode];
  S.now = pendingNow({ prev: finLabel("stuck"), t: { id: t.id, ti: t.ti, p: t.p }, msg });
  render();
  return queue(async () => {
    try {
      const r = await api(`tasks/${t.id}/unstick`, { body: { mode, note: note || null, key: uid() } });
      if (seq === S.nowSeq) S.now = r.now;
      const list = (r.created || []).map((x, i) => `<div class="li">${i + 1}. ${esc(x.title)}${x.estimate_min ? ` · ${x.estimate_min} мин` : ""}</div>`).join("");
      const small = r.small ? `<div class="li">• ${esc(r.small.title)} · ${r.small.estimate_min} мин</div>` : "";
      toast(`<b>${r.created?.length ? `Разбил на ${r.created.length}` : mode === "wait" ? "Жду" : r.small ? "Начни с малого" : "Застрял"}</b>${r.reply ? `<div class="li">${esc(r.reply)}</div>` : ""}${small}${list}`, r.created?.length ? 8000 : 5000);
    } catch (e) {
      if (seq === S.nowSeq) S.now = before;
      fail(e);
    } finally {
      if (seq === S.nowSeq) { render(); saveCache(); }
      invalidate("tasks", "day");
    }
  });
}

function reasonsSheet() {
  const id = S.now?.card?.t?.id;
  if (!id) return;
  openSheet(`<div class="sheet-top"><h3>Почему не сейчас?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <div class="group prio-entry"><button class="row" data-act="prioSheet"><span class="e">⚡</span><div class="grow"><div class="t">Есть дело важнее</div><div class="s">Выбрать, чем заняться сейчас</div></div>${I.chev}</button></div>
    <div class="reasons">${REASONS.map(([k, e, l]) => `<button class="reason" data-act="reject" data-r="${k}"><span class="e">${e}</span>${l}</button>`).join("")}</div>
    <div class="section-h">Отложить</div>
    <div class="segmented">${SNOOZE.map(([k, l]) => `<button data-act="snooze" data-r="${k}">${l}</button>`).join("")}</div>`);
}

// ---------- Задачи ----------
function taskMeta(t) {
  const bits = [];
  if (t.estimate_min) bits.push(`<span>◷ ${t.estimate_min} мин</span>`);
  if (t.due_at) bits.push(`<span class="${t.due_kind === "hard" ? "hard" : "soft"}">${t.due_kind === "hard" ? "⚑ " : ""}до ${esc(dueLabel(t.due_at))}</span>`);
  if (t.context === "pc") bits.push("<span>💻 ПК</span>");
  if (t.context === "outside") bits.push("<span>🚶 вне дома</span>");
  if (t.recur === "daily" || t.slot) bits.push("<span>🔁 регулярное</span>");
  if (t.snoozed_until) bits.push(`<span>💤 до ${esc(dueLabel(t.snoozed_until))}</span>`);
  if (t.plan_date && t.plan_date !== "later") bits.push(`<span>📌 ${esc(dueLabel(t.plan_date + "T12:00:00"))}</span>`);
  return bits.join("");
}

function renderTasks() {
  const all = S.tasks;
  const counts = { active: 0, waiting: 0, inbox: 0, recur: S.templates?.length || 0 };
  (all || []).forEach((t) => counts[t.status]++);
  const seg = `<div class="segmented four">${[["active", "Активные"], ["waiting", "Ждут"], ["inbox", "Входящие"], ["recur", "Регулярные"]].map(([k, l]) =>
    `<button class="${S.filter === k ? "on" : ""}" data-act="filter" data-f="${k}">${l}${counts[k] && k !== "recur" ? ` · ${counts[k]}` : ""}</button>`).join("")}</div>`;
  let h = nav("Задачи", all ? `${all.length} в работе` : "") + seg;
  if (!all) return h + `<div class="skeleton"><div class="sk"></div><div class="sk"></div><div class="sk" style="width:60%"></div></div>`;
  if (S.filter === "recur") return h + renderTemplates();
  const list = all.filter((t) => t.status === S.filter);
  if (!list.length) return h + `<div class="empty"><div class="big" style="background:var(--fill)">✓</div><h2>Пусто</h2><p>${S.filter === "waiting" ? "Ничего не ждёшь." : S.filter === "inbox" ? "Всё разобрано." : "Добавь задачу внизу."}</p></div>`;
  const order = (S.meta?.projects || []).map((p) => p.short);
  const groups = new Map();
  for (const t of list) { const k = t.project || "—"; if (!groups.has(k)) groups.set(k, []); groups.get(k).push(t); }
  const keys = [...groups.keys()].sort((a, b) => (order.indexOf(a) + 1 || 99) - (order.indexOf(b) + 1 || 99));
  for (const k of keys) {
    h += `<div class="section-h proj-h"><span class="dot" style="background:${projColor(k)}"></span>${esc(k === "—" ? "Без проекта" : `${k} · ${projName(k)}`)}</div><div class="group">`;
    h += groups.get(k).map((t) => `<div class="row indent" data-act="openTask" data-id="${t.id}" id="task-${t.id}">
      <button class="check" data-act="checkTask" data-id="${t.id}" aria-label="Готово">${I.check}</button>
      <div class="grow"><div class="t">${esc(t.title)}</div><div class="meta">${taskMeta(t)}</div></div>${I.chev}</div>`).join("");
    h += `</div>`;
  }
  return h;
}

function renderTemplates() {
  const list = S.templates || [];
  if (!list.length) return `<div class="empty"><div class="big" style="background:var(--fill)">🔁</div><h2>Регулярных дел нет</h2><p>Напиши внизу, например: «каждый день выкладывать два рилса».</p></div>`;
  let h = `<div class="group">${list.map((t) => {
    const done = (t.today || []).filter((x) => x.status === "done").length, n = (t.today || []).length;
    const sk = statsNow()?.streaks.regular.find((x) => x.id === t.id);
    return `<div class="row indent" data-act="openTemplate" data-id="${t.id}">
      <span class="tpl-ic" style="background:${projColor(t.project)}">${I.repeat}</span>
      <div class="grow"><div class="t">${esc(t.unit_title || t.title)}</div>
        <div class="meta"><span>🕐 ${esc((t.times || []).join(" · "))}</span>${t.estimate_min ? `<span>◷ ${t.estimate_min} мин в день</span>` : ""}${n ? `<span class="${done === n ? "ok" : ""}">сегодня ${done} из ${n}</span>` : ""}${sk?.current ? `<span>🔥 ${sk.current} ${daysWord(sk.current)}</span>` : ""}</div></div>${I.chev}</div>`;
  }).join("")}</div>`;
  return h + `<div class="footnote">Каждый день из регулярного дела появляются отдельные задачи — по одной на каждое время. В «Сейчас» они встают первыми, когда подходит их время, а несделанные за день сгорают.</div>`;
}

function templateSheet(id) {
  const t = (S.templates || []).find((x) => x.id === id);
  if (!t) return;
  const today = (t.today || []).map((x) => `<div class="row"><button class="check ${x.status === "done" ? "on" : ""}" data-act="checkInst" data-id="${x.id}" ${x.status !== "active" ? "disabled" : ""} aria-label="Сделано">${I.check}</button>
    <div class="grow">${x.at ? esc(hm(x.at)) : "—"}</div><span class="val">${x.status === "done" ? "сделано" : x.status === "dropped" ? "пропущено" : ""}</span></div>`).join("");
  openSheet(`<div class="sheet-top"><h3 style="margin-right:8px">${esc(t.unit_title || t.title)}</h3><button class="link" data-act="closeSheet">Готово</button></div>
    <div class="group">
      <div class="row"><div class="grow">Время</div><span class="val">${esc((t.times || []).join(", "))}</span></div>
      <div class="row"><div class="grow">Раз в день</div><span class="val">${(t.times || []).length}</span></div>
      <div class="row"><div class="grow">Проект</div><span class="val">${esc(t.project ? `${t.project} · ${projName(t.project)}` : "—")}</span></div>
      ${t.estimate_min ? `<div class="row"><div class="grow">Всего в день</div><span class="val">${t.estimate_min} мин</span></div>` : ""}
    </div>
    ${today ? `<div class="section-h">Сегодня</div><div class="group">${today}</div>` : ""}
    <div class="section-h">Поправить словами</div>
    <textarea class="field" id="editText" rows="2" placeholder="«в 13:00 и в 21:00», «три раза в день», «по 15 минут»"></textarea>
    <div style="height:10px"></div>
    <button class="btn tinted" data-act="editTask" data-id="${id}">Применить</button>
    <div style="height:10px"></div>
    <button class="btn red-t" data-act="taskOp" data-id="${id}" data-op="drop">Больше не делать</button>`);
}

function weekTasks() {
  return S.week ? [...S.week.days.flatMap((d) => d.items.map((t) => ({ ...t, plan_day: d.key }))), ...S.week.later] : [];
}

function taskSheet(id) {
  const t = (S.tasks || []).find((x) => x.id === id) || weekTasks().find((x) => x.id === id);
  if (!t) return;
  const days = Array.from({ length: 7 }, (_, i) => new Date(Date.now() + i * 864e5));
  const moveRow = `<div class="section-h">Перенести на день</div>
    <div class="daypick">${days.map((d, i) => {
      const k = dayKey(d);
      const on = (t.plan_day || t.plan_date) === k;
      return `<button class="${on ? "on" : ""}" data-act="moveTask" data-id="${id}" data-date="${k}"><span>${i === 0 ? "Сег" : i === 1 ? "Завт" : esc(fmt({ weekday: "short" }).format(d))}</span><b>${esc(fmt({ day: "numeric" }).format(d))}</b></button>`;
    }).join("")}</div>`;
  const info = [
    ["Проект", t.project ? `${t.project} · ${projName(t.project)}` : "—"],
    ["Срок", t.due_at ? `${dueLabel(t.due_at)}${t.due_kind === "hard" ? " · жёсткий" : ""}` : "нет"],
    ["Оценка", t.estimate_min ? `${t.estimate_min} мин` : "—"],
    ["Где", { pc: "за ПК", outside: "вне дома", any: "где угодно" }[t.context] || "—"],
  ];
  openSheet(`<div class="sheet-top"><h3 style="margin-right:8px">${esc(t.title)}</h3><button class="link" data-act="closeSheet">Готово</button></div>
    <div class="group">${info.map(([k, v]) => `<div class="row"><div class="grow">${k}</div><span class="val">${esc(v)}</span></div>`).join("")}</div>
    ${t.recur === "daily" || t.slot ? "" : moveRow}
    <div class="section-h">Действия</div>
    <div class="group">
      <button class="row" data-act="taskOp" data-id="${id}" data-op="done"><div class="grow" style="color:var(--green);font-weight:600">Готово</div></button>
      ${t.status !== "waiting" ? `<button class="row" data-act="taskOp" data-id="${id}" data-op="wait"><div class="grow">Жду ответа</div></button>` : ""}
      ${t.status !== "active" ? `<button class="row" data-act="taskOp" data-id="${id}" data-op="activate"><div class="grow">В активные</div></button>` : `<button class="row" data-act="taskOp" data-id="${id}" data-op="inbox"><div class="grow">Во входящие</div></button>`}
      <button class="row" data-act="taskOp" data-id="${id}" data-op="drop"><div class="grow" style="color:var(--red)">Удалить</div></button>
    </div>
    <div class="section-h">Отложить</div>
    <div class="segmented">${SNOOZE.map(([k, l]) => `<button data-act="taskOp" data-id="${id}" data-op="snooze_${k}">${l}</button>`).join("")}</div>
    <div class="section-h">Поправить словами</div>
    <textarea class="field" id="editText" rows="2" placeholder="«срок в пятницу», «это на 2 часа», «проект STOL»"></textarea>
    <div style="height:10px"></div>
    <button class="btn tinted" data-act="editTask" data-id="${id}">Применить</button>`);
}

async function taskOp(id, op) {
  closeSheet();
  try {
    const r = await api(`tasks/${id}`, { body: { op } }), task = r.task;
    const msg = { done: "Готово ✓", drop: "Удалено", wait: "Жду ответа", activate: "В активных", inbox: "Во входящих" }[op] || "Отложено";
    if (!cheerToast(r, task.title)) toast(`<b>${esc(msg)}</b>${esc(task.title)}`, 2200);
    invalidate("now", "day", "tasks", "stats");
    await load(S.tab === "day" ? "day" : "tasks");
  } catch (e) { fail(e); }
}

// ---------- Перетаскивание в плане недели ----------
// Тач: долгое нажатие (0,3 с) поднимает карточку; движение раньше — это прокрутка. Мышь: сразу при сдвиге на 6 px.
const DRAG = { el: null, pending: null, active: false, ghost: null, dy: 0, x: 0, y: 0, fromKey: null, raf: 0, suppressClick: false };

function dragStart(el, x, y) {
  const r = el.getBoundingClientRect();
  DRAG.el = el; DRAG.active = true; DRAG.dy = y - r.top; DRAG.fromKey = el.closest(".wlist")?.dataset.key;
  const g = el.cloneNode(true);
  g.classList.add("ghost");
  g.style.width = `${r.width}px`; g.style.left = `${r.left}px`; g.style.top = `${r.top}px`;
  document.body.appendChild(g);
  DRAG.ghost = g;
  el.classList.add("placeholder");
  document.body.classList.add("dragging");
  dragMove(x, y);
  autoScroll();
}

function dragMove(x, y) {
  DRAG.x = x; DRAG.y = y;
  DRAG.ghost.style.top = `${y - DRAG.dy}px`;
  const under = document.elementFromPoint(Math.min(Math.max(x, 24), innerWidth - 24), y);
  if (!under) return;
  const card = under.closest(".pcard:not(.placeholder)");
  const list = card?.closest(".wlist") || under.closest(".wday")?.querySelector(".wlist");
  if (!list) return;
  list.querySelector(".wempty")?.remove();
  if (card) {
    const r = card.getBoundingClientRect();
    if (y < r.top + r.height / 2) card.before(DRAG.el); else card.after(DRAG.el);
  } else if (DRAG.el.parentElement !== list) list.appendChild(DRAG.el);
}

function autoScroll() {
  cancelAnimationFrame(DRAG.raf);
  const step = () => {
    if (!DRAG.active) return;
    const edgeTop = 110, edgeBottom = innerHeight - 170;
    const v = DRAG.y < edgeTop ? -Math.min(18, (edgeTop - DRAG.y) / 4) : DRAG.y > edgeBottom ? Math.min(18, (DRAG.y - edgeBottom) / 4) : 0;
    if (v) { view.scrollBy(0, v); dragMove(DRAG.x, DRAG.y); }
    DRAG.raf = requestAnimationFrame(step);
  };
  DRAG.raf = requestAnimationFrame(step);
}

async function dragEnd() {
  cancelAnimationFrame(DRAG.raf);
  const el = DRAG.el, list = el.closest(".wlist");
  DRAG.ghost?.remove();
  el.classList.remove("placeholder");
  document.body.classList.remove("dragging");
  DRAG.active = false; DRAG.ghost = null; DRAG.el = null; DRAG.suppressClick = true;
  setTimeout(() => (DRAG.suppressClick = false), 400);
  if (!list) return;
  // Нумерация на месте сразу, данные — после ответа сервера
  document.querySelectorAll(".wlist").forEach((l) => l.querySelectorAll(".pcard .num").forEach((n, i) => (n.textContent = i + 1)));
  const key = list.dataset.key, id = +el.dataset.id;
  try {
    if (key === "later") await api("plan", { body: { date: null, ids: [id] } });
    else await api("plan", { body: { date: key, ids: [...list.querySelectorAll(".pcard")].map((c) => +c.dataset.id) } });
    invalidate("now");
    await load("day");
  } catch (e) { fail(e); load("day"); }
}

document.addEventListener("touchstart", (e) => {
  const el = e.target.closest?.(".wlist .pcard");
  if (!el || e.touches.length > 1) return;
  const t = e.touches[0];
  DRAG.pending = { el, x: t.clientX, y: t.clientY, timer: setTimeout(() => { if (DRAG.pending) { const p = DRAG.pending; DRAG.pending = null; dragStart(p.el, DRAG.x || p.x, DRAG.y || p.y); } }, 300) };
  DRAG.x = t.clientX; DRAG.y = t.clientY;
}, { passive: true });
document.addEventListener("touchmove", (e) => {
  const t = e.touches[0];
  if (DRAG.active) { e.preventDefault(); dragMove(t.clientX, t.clientY); return; }
  if (DRAG.pending && Math.hypot(t.clientX - DRAG.pending.x, t.clientY - DRAG.pending.y) > 8) { clearTimeout(DRAG.pending.timer); DRAG.pending = null; }
  DRAG.x = t.clientX; DRAG.y = t.clientY;
}, { passive: false });
const touchEnd = () => {
  if (DRAG.pending) { clearTimeout(DRAG.pending.timer); DRAG.pending = null; }
  if (DRAG.active) dragEnd();
};
document.addEventListener("touchend", touchEnd);
document.addEventListener("touchcancel", touchEnd);
document.addEventListener("contextmenu", (e) => { if (e.target.closest?.(".pcard")) e.preventDefault(); });
// Мышь (десктоп)
document.addEventListener("mousedown", (e) => {
  const el = e.target.closest?.(".wlist .pcard");
  if (!el || e.button !== 0) return;
  DRAG.pending = { el, x: e.clientX, y: e.clientY, timer: 0 };
});
document.addEventListener("mousemove", (e) => {
  if (DRAG.active) return dragMove(e.clientX, e.clientY);
  if (DRAG.pending && Math.hypot(e.clientX - DRAG.pending.x, e.clientY - DRAG.pending.y) > 6) {
    const p = DRAG.pending; DRAG.pending = null; dragStart(p.el, e.clientX, e.clientY);
  }
});
document.addEventListener("mouseup", () => { DRAG.pending = null; if (DRAG.active) dragEnd(); });

// ---------- План: неделя и день ----------
const hmin = (m) => (m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} мин` : ""}` : `${m} мин`);
// Коротко для подписи над столбиком: «45 мин», «2 ч», «1 ч 15 м»
const hshort = (m) => (m >= 60 ? `${Math.floor(m / 60)} ч${m % 60 ? ` ${m % 60} м` : ""}` : `${m} мин`);

function renderPlan() {
  const mode = `<div class="segmented">${[["week", "Неделя"], ["day", "День"]].map(([k, l]) => `<button class="${S.planMode === k ? "on" : ""}" data-act="planMode" data-m="${k}">${l}</button>`).join("")}</div>`;
  if (S.planMode === "week") return renderWeek(mode);
  return renderDay(mode);
}

function pcard(t, n) {
  const due = t.due_at ? `<span class="${t.due_kind === "hard" ? "hard" : "soft"}">${t.due_kind === "hard" ? "⚑ " : ""}до ${esc(dueLabel(t.due_at))}</span>` : "";
  return `<div class="pcard${t.pinned ? " pinned" : ""}" data-id="${t.id}" data-act="openWeekTask">
    <span class="num">${n}</span><span class="pdot" style="background:${projColor(t.project)}"></span>
    <div class="grow"><div class="t">${esc(t.title)}</div><div class="meta"><span>◷ ${t.estimate_min || 30} мин</span>${due}${t.context === "pc" ? "<span>💻</span>" : t.context === "outside" ? "<span>🚶</span>" : ""}${t.project ? `<span>${esc(t.project)}</span>` : ""}</div></div>
    <span class="grip" aria-hidden="true">${I.grip}</span></div>`;
}

function renderWeek(mode) {
  const w = S.week;
  const right = `<button class="icon-btn" data-act="replan" aria-label="Пересобрать неделю">${I.refresh}</button>`;
  let h = nav("План", S.weekOffset ? `через ${S.weekOffset} нед.` : "Неделя вперёд · держи и тащи", right) + mode;
  h += `<div class="weeknav"><button class="link" data-act="weekNav" data-d="-1" ${S.weekOffset ? "" : "disabled"}>‹ Раньше</button><button class="link" data-act="weekNav" data-d="1" ${S.weekOffset >= 4 ? "disabled" : ""}>Дальше ›</button></div>`;
  if (!w) return h + `<div class="skeleton"><div class="sk"></div><div class="sk"></div><div class="sk" style="width:70%"></div></div>`;
  const todayKey = dayKey(new Date());
  for (const d of w.days) {
    const date = new Date(d.date);
    const name = fmt({ weekday: "long", day: "numeric", month: "long" }).format(date);
    const tag = d.key === todayKey ? "Сегодня" : d.key === dayKey(new Date(Date.now() + 864e5)) ? "Завтра" : "";
    const pct = d.capacity ? Math.min(100, Math.round((d.used / d.capacity) * 100)) : d.used ? 100 : 0;
    const over = d.used > d.capacity;
    const offBtn = d.key >= todayKey ? `<button class="offbtn ${d.off ? "on" : ""}" data-act="weekOff" data-day="${d.key}" aria-pressed="${!!d.off}" aria-label="${d.off ? "Отменить выходной" : "Сделать выходным"}">🌴${d.off ? " Выходной" : ""}</button>` : "";
    h += `<section class="wday ${d.off ? "off" : ""}">
      <div class="wday-h"><div class="wtitle">${esc(name[0].toUpperCase() + name.slice(1))}${tag ? ` <span class="tag">${tag}</span>` : ""}${offBtn}</div>
        <div class="wsub">${d.off ? "Выходной: дела сюда не планируются, серии не сгорят" : `${blocksLabel(d)}свободно ${hmin(d.free)}`}</div>
        ${d.off && !d.used ? "" : `<div class="load ${over ? "over" : ""}"><span class="lbar"><i style="width:${pct}%"></i></span><span>${hmin(d.used)} из ${hmin(d.capacity)}</span></div>`}</div>
      ${w.daily.length && d.key !== todayKey ? `<div class="dailies">${w.daily.map((t) => { const n = t.unit_title || t.title; return `<span class="chip">${I.repeat}${esc(n.length > 24 ? n.slice(0, 23) + "…" : n)}${t.times?.length ? ` · ${esc(t.times.join(", "))}` : ""}</span>`; }).join("")}</div>` : ""}
      <div class="wlist" data-key="${d.key}">${d.items.map((t, i) => pcard(t, i + 1)).join("") || `<div class="wempty">${d.off ? "Отдых 🌴" : "Свободный день — перетащи сюда задачу"}</div>`}</div>
    </section>`;
  }
  h += `<section class="wday"><div class="wday-h"><div class="wtitle">Позже</div><div class="wsub">Не влезло в неделю или нельзя начать раньше</div></div>
    <div class="wlist" data-key="later">${w.later.map((t, i) => pcard(t, i + 1)).join("") || `<div class="wempty">Пусто</div>`}</div></section>`;
  h += `<div class="footnote">Задачи разложены по свободному времени с запасом 25%: пары, дорога и сроки учтены. Перетащенные задачи закрепляются, «Сейчас» предлагает их в этом порядке. 🌴 — сделать день выходным. ↻ — пересобрать неделю заново.</div>`;
  return h;
}

function renderDay(mode) {
  const seg = `<div class="segmented">${["Сегодня", "Завтра"].map((l, i) => `<button class="${S.day === i ? "on" : ""}" data-act="day" data-d="${i}">${l}</button>`).join("")}</div>`;
  const d = S.today;
  const dateTxt = d ? fmt({ weekday: "long", day: "numeric", month: "long" }).format(new Date(d.date)) : "";
  let h = nav("План", dateTxt ? dateTxt[0].toUpperCase() + dateTxt.slice(1) : "") + mode + seg;
  if (!d) return h + `<div class="skeleton"><div class="sk"></div><div class="sk"></div><div class="sk"></div></div>`;
  if (d.off) h += `<div class="banner off" style="margin-top:6px"><span class="e">🌴</span><span class="grow">Выходной: серии не сгорят, по ежедневным делам — одно напоминание</span><button class="link" data-act="offSheet">Изменить</button></div>`;
  if (d.daily?.length) {
    h += `<div class="section-h" style="margin-top:6px">Регулярные</div><div class="group">${d.daily.map((t) => {
      const time = t.time || (t.due_at ? hm(t.due_at) : "");
      const check = t.preview ? `<span class="tpl-ic sm">${I.repeat}</span>`
        : `<button class="check ${t.done_today ? "on" : ""}" data-act="checkDaily" data-id="${t.id}" ${t.done_today || t.status !== "active" ? "disabled" : ""} aria-label="Сделано">${I.check}</button>`;
      return `<div class="row indent">${check}
      <div class="grow"><div class="t">${esc(t.title)}</div><div class="meta">${time ? `<span>🕐 ${esc(time)}</span>` : ""}<span>◷ ${t.estimate_min || 30} мин</span>${t.done_today ? "<span>сделано ✓</span>" : ""}</div></div></div>`;
    }).join("")}</div><div style="height:8px"></div>`;
  }
  if (d.unrated) h += `<div class="banner red" style="color:var(--orange);background:color-mix(in srgb,var(--orange) 14%,transparent)">${I.warn}<span>${d.unrated_noun === "занятий" ? "Занятий" : "Пар"} без оценки: ${d.unrated}. Отметь ниже, насколько можно работать.</span></div>`;
  const entries = [
    ...d.items.map((x) => ({ ...x, sort: x.start })),
    ...d.slots.map((x) => ({ kind: "free", start: x.start, end: x.end, min: x.min, sort: x.start })),
  ].sort((a, b) => a.sort.localeCompare(b.sort) || (a.kind === "free" ? 1 : -1));
  if (!entries.length) h += `<div class="footnote" style="margin:10px 4px">Событий нет.</div>`;
  h += `<div class="tl">${entries.map((x) => {
    const time = `<div class="time">${hm(x.start)}</div>`;
    const bk = esc(blockKey(x));
    if (x.kind === "free") return time + `<div class="slot free"><div class="t">Свободно · ${x.min} мин</div><div class="s">${hm(x.start)}–${hm(x.end)}</div></div>`;
    if (x.kind === "commute") return time + `<div class="slot commute" ${x.source ? `data-act="openBlock" data-k="${bk}"` : ""}><div class="t">${esc(x.title[0].toUpperCase() + x.title.slice(1))}</div><div class="s">${hm(x.start)}–${hm(x.end)} · мелочи с телефона</div></div>`;
    if (x.kind === "class") {
      // rating — постоянная оценка (кнопки ниже); eff — на этот день, с исключением «сегодня…»
      const ask = x.ask ?? true, r = x.rating ?? (ask ? null : 3), eff = x.eff ?? r ?? 3, set = ratingSet(x.sched);
      const today = x.mark !== null && x.mark !== undefined ? ` · <b class="mark">${d.day_key === dayKey(new Date()) ? "сегодня" : "в этот день"}: ${esc(set[x.mark][1].toLowerCase())}</b>` : "";
      return time + `<div class="slot r${eff}" data-act="openBlock" data-k="${bk}"><div class="t">${esc(x.title)}</div><div class="s">${hm(x.start)}–${hm(x.end)}${r === null ? " · без оценки" : ""}${today}</div>
        <div class="rate">${set.map(([k, l]) => `<button class="r${k} ${String(r) === k ? "on" : ""}" data-act="rate" data-key="${esc(x.key)}" data-r="${k}">${l}</button>`).join("")}</div></div>`;
    }
    return time + `<div class="slot event"><div class="t">${esc(x.title)}</div><div class="s">${hm(x.start)}–${hm(x.end)}</div></div>`;
  }).join("")}</div>`;
  if (d.top.length) {
    h += `<div class="section-h">Главное на день</div><div class="group">${d.top.map((t, i) =>
      `<div class="row"><span class="val" style="width:18px">${i + 1}</span><div class="grow"><div class="t">${esc(t.title)}</div><div class="s">${esc([t.project, t.estimate_min ? `${t.estimate_min} мин` : null, t.due_at ? `до ${dueLabel(t.due_at)}` : null].filter(Boolean).join(" · "))}</div></div></div>`).join("")}</div>`;
  }
  if (d.deadlines.length) {
    h += `<div class="section-h">Сроки</div><div class="group">${d.deadlines.map((t) =>
      `<div class="row"><div class="grow t">${esc(t.title)}</div><span class="val" style="color:${t.due_kind === "hard" ? "var(--red)" : "var(--orange)"}">${esc(dueLabel(t.due_at))}</span></div>`).join("")}</div>`;
  }
  if (d.calendarStaleH !== null) h += `<div class="footnote">Календарь не обновлялся ${d.calendarStaleH} ч.</div>`;
  return h;
}

// ---------- Ещё ----------
function mdRender(md) {
  const out = [];
  let list = false;
  for (const line of md.split("\n")) {
    const l = line.trim();
    if (l.startsWith("- ")) { if (!list) { out.push("<ul>"); list = true; } out.push(`<li>${esc(l.slice(2))}</li>`); continue; }
    if (list) { out.push("</ul>"); list = false; }
    if (l.startsWith("## ")) out.push(`<h2>${esc(l.slice(3))}</h2>`);
    else if (l.startsWith("# ")) out.push(`<h1>${esc(l.slice(2))}</h1>`);
    else if (l) out.push(`<p>${esc(l)}</p>`);
  }
  if (list) out.push("</ul>");
  return out.join("");
}

function renderMore() {
  let h = nav("Ещё", "");
  if (MULTI) h += accountSection() + moreSetupSection();
  h += schedSection();
  h += `<div class="section-h">Отдых</div><div class="group"><button class="row" data-act="offSheet"><span class="e">🌴</span><div class="grow">Выходной</div><span class="val">${esc(offVal())}</span>${I.chev}</button></div>
    <div class="footnote">Серии в выходной не сгорают, уведомлений почти нет.</div>`;
  // Пары — расписание вуза владельца, как раньше; у остальных оценки занятий — внутри каждого расписания
  if (!(MULTI && !S.me?.owner)) {
    h += `<div class="section-h">Пары</div>`;
    if (!S.pairs) h += `<div class="skeleton"><div class="sk"></div></div>`;
    else if (!S.pairs.length) h += `<div class="footnote">Расписание не подключено.</div>`;
    else h += `<div class="group">${S.pairs.map((p) => `<div class="row" style="display:block"><div class="t" style="font-size:15px">${esc(p.short)}</div>
      <div class="rate">${RATING.map(([k, l]) => `<button class="r${k} ${String(p.rating) === k ? "on" : ""}" data-act="rate" data-key="${esc(p.key)}" data-r="${k}">${l}</button>`).join("")}</div></div>`).join("")}</div>
      <div class="footnote">Не иду — пара не мешает. Работаю — время свободно. Мелочи — только задачи до 15 минут с телефона. Не могу — время занято. Без оценки считается «не могу».</div>`;
  }
  const c = S.context;
  h += `<div class="section-h">Контекст по проектам</div><div class="group">
    <button class="row" data-act="openContext"><div class="grow">Открыть контекст</div><span class="val">${c?.text ? `${c.text.length} симв.` : "пусто"}</span>${I.chev}</button>
    ${MULTI && !S.me?.owner && !S.me?.llm ? "" : `<button class="row" data-act="curate"><div class="grow" style="color:var(--blue)">Актуализировать сейчас</div></button>`}
    ${c?.doc_url ? `<a class="row" href="${esc(c.doc_url)}" target="_blank" rel="noreferrer" style="color:inherit;text-decoration:none"><div class="grow">Google Doc</div><span class="val">${c.can_write ? "синхронизирован" : "только чтение"}</span>${I.chev}</a>` : ""}
  </div>
  <div class="footnote">${MULTI && !S.me?.owner ? `Что приложение знает о вас: проекты, люди, договорённости, ограничения. Собирается при знакомстве, ${S.me?.llm ? "дополняется ИИ по ходу работы" : "с ИИ будет дополняться сам"}; поправить можно в любой момент.` : "Бот сам дополняет контекст по новым фактам, завершениям и ожиданиям. Правки в документе главнее."}</div>
  ${pushSection()}
  ${MULTI ? "" : `<div class="section-h">На экран «Домой»</div>
  <div class="footnote">В Safari: «Поделиться» → «На экран „Домой“». Приложение откроется на весь экран, как обычное.</div>`}
  ${MULTI ? dangerSection() : ""}`;
  return h;
}

// ---------- Расписание: вуз, школа, работа, дорога ----------
const SK = { uni: ["🎓", "Вуз"], school: ["🏫", "Школа"], work: ["💼", "Работа"], other: ["📌", "Другое"] };
const WD = ["Пн", "Вт", "Ср", "Чт", "Пт", "Сб", "Вс"];
const plural = (n, one, few, many) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? one : a >= 2 && a <= 4 && (b < 12 || b > 14) ? few : many; };

/** Неделя в плане: «3 пары · работа · свободно …» */
function blocksLabel(d) {
  const b = d.blocks || (d.classes ? { uni: d.classes } : {});
  const parts = [];
  if (b.uni) parts.push(`${b.uni} ${plural(b.uni, "пара", "пары", "пар")}`);
  if (b.school) parts.push(`${b.school} ${plural(b.school, "урок", "урока", "уроков")}`);
  if (b.work) parts.push("работа");
  if (b.other) parts.push(`${b.other} ${plural(b.other, "занятие", "занятия", "занятий")}`);
  return parts.length ? parts.join(" · ") + " · " : "";
}

/** Дни подряд: [1,2,3,4,5] → «Пн–Пт», [1,3,5] → «Пн, Ср, Пт» */
function daysLabel(wds) {
  const w = [...new Set(wds)].sort((a, b) => a - b);
  if (w.length >= 3 && w.every((x, i) => !i || x === w[i - 1] + 1)) return `${WD[w[0] - 1]}–${WD[w[w.length - 1] - 1]}`;
  return w.map((x) => WD[x - 1]).join(", ");
}

/** Коротко о ручной неделе: «Пн–Пт 09:00–18:00» или «12 занятий в неделю» */
function weekSummary(items) {
  if (!items?.length) return "пусто";
  const same = items.every((x) => x.start === items[0].start && x.end === items[0].end && x.title === items[0].title && !x.parity);
  if (same) return `${daysLabel(items.map((x) => x.wd))} ${items[0].start}–${items[0].end}`;
  return `${items.length} ${plural(items.length, "занятие", "занятия", "занятий")} в неделю`;
}

function schedSection() {
  const list = S.scheds;
  let h = `<div class="section-h">Расписание</div>`;
  if (!list) return h + `<div class="skeleton"><div class="sk"></div></div>`;
  h += `<div class="group">${list.map((x) => {
    const sub = [x.type === "ics" ? `календарь · ${x.host}` : weekSummary(x.items), x.commute_min ? `дорога ${x.commute_min} мин` : "без дороги"].join(" · ");
    return `<button class="row" data-act="openSched" data-id="${esc(x.id)}"><span class="e">${SK[x.kind]?.[0] || "📌"}</span>
      <div class="grow"><div class="t">${esc(x.name)}</div><div class="s">${esc(sub)}${x.error ? ` · <span style="color:var(--red)">не загрузилось</span>` : ""}</div></div>${I.chev}</button>`;
  }).join("")}
    <button class="row" data-act="openSched" data-id=""><span class="e" style="color:var(--blue)">${I.plus}</span><div class="grow" style="color:var(--blue)">Добавить расписание</div></button></div>
  <div class="footnote">Пары, уроки, работа по графику. В это время «Сейчас» не предлагает дел, а в дороге — только мелочи с телефона. «Сегодня не иду» и «сегодня из дома» — тапом по занятию в «План → День».</div>`;
  return h;
}

// Черновик расписания в шторке: S.sed
function sedFrom(x) {
  if (!x) return { id: null, kind: "work", name: "", commute_min: 0, type: "manual", url: "", items: [], this_week: null, from: null, to: null, subjects: [], add: { wds: [1, 2, 3, 4, 5], start: "09:00", end: "18:00", title: "", parity: null } };
  return {
    id: x.id, kind: x.kind, name: x.name, commute_min: x.commute_min, type: x.type, url: "", host: x.host, legacy: x.legacy,
    items: (x.items || []).map((i) => ({ ...i })), this_week: x.this_week, from: x.from, to: x.to, subjects: x.subjects || [],
    events: x.events, error: x.error, source: x.source,
    add: { wds: [], start: ADD_DEFAULT[x.kind][0], end: ADD_DEFAULT[x.kind][1], title: "", parity: null },
  };
}

const ADD_DEFAULT = { uni: ["09:00", "10:30", []], school: ["08:30", "09:15", []], work: ["09:00", "18:00", [1, 2, 3, 4, 5]], other: ["18:00", "19:00", []] };

function schedSheetHtml() {
  const e = S.sed, legacy = e.legacy, set = ratingSet(e.kind);
  const kindSeg = legacy ? "" : `<div class="segmented four sed-kind">${Object.entries(SK).map(([k, [ic, l]]) => `<button class="${e.kind === k ? "on" : ""}" data-act="sedKind" data-k="${k}">${ic} ${l}</button>`).join("")}</div>`;
  let h = `<div class="sed"><div class="sheet-top"><h3 style="margin-right:8px">${esc(e.id ? e.name : "Новое расписание")}</h3><button class="link" data-act="closeSheet">Закрыть</button></div>
    ${kindSeg}
    <div class="group">
      ${legacy ? "" : `<label class="row"><div class="grow">Название</div><input class="sed-in" data-f="name" maxlength="40" value="${esc(e.name)}" placeholder="${esc(SK[e.kind][1])}"></label>`}
      <label class="row"><div class="grow">Дорога в одну сторону</div><input class="sed-in num" data-f="commute_min" type="number" inputmode="numeric" min="0" max="240" value="${e.commute_min}"><span class="val">мин</span></label>
    </div>
    <div class="footnote">0 — удалённо или рядом с домом. Дорога считается до первого и после последнего занятия дня, на которые вы идёте: в это время — только мелочи с телефона.</div>`;
  if (!legacy) h += `<div class="section-h">Откуда расписание</div>
    <div class="segmented">${[["manual", "Вручную по дням"], ["ics", "Ссылка-календарь"]].map(([k, l]) => `<button class="${e.type === k ? "on" : ""}" data-act="sedType" data-t="${k}">${l}</button>`).join("")}</div>`;
  if (e.type === "ics") {
    h += `<div class="group">
      ${e.host ? `<div class="row"><div class="grow">Подключено</div><span class="val">${esc(e.host)}${e.events ? ` · ${e.events} ${plural(e.events, "занятие", "занятия", "занятий")}` : ""}</span></div>` : ""}
      <label class="row"><input class="sed-in wide" data-f="url" type="url" inputmode="url" autocomplete="off" autocapitalize="off" spellcheck="false" value="${esc(e.url)}" placeholder="${e.host ? "Новая ссылка — если нужно заменить" : "https://… или webcal://…"}"></label>
    </div>
    ${e.error ? `<p class="gate-err" style="margin:8px 4px 0">Не загрузилось: ${esc(e.error)}</p>` : ""}
    <div class="footnote">Ссылка в формате iCal (ICS). Google Календарь: настройки календаря → «Закрытый адрес в формате iCal». Яндекс Календарь: «Поделиться» → «Ссылка на календарь». В сервисе расписания вуза или школы ищите «Экспорт в календарь» или «iCal». Ссылку никто, кроме приложения, не увидит.</div>`;
  } else {
    const items = [...e.items].map((x, i) => ({ ...x, i })).sort((a, b) => a.wd - b.wd || a.start.localeCompare(b.start));
    h += items.length ? `<div class="group">${items.map((x) => `<div class="row sed-item"><span class="wd">${WD[x.wd - 1]}</span>
        <div class="grow"><div class="t">${esc(x.title)}</div><div class="s">${x.start}–${x.end}${x.parity ? ` · ${x.parity === "odd" ? "нечётные" : "чётные"} недели` : ""}</div></div>
        <button class="mini-x" data-act="sedDelItem" data-i="${x.i}" aria-label="Убрать">${I.xmark}</button></div>`).join("")}</div>`
      : `<div class="footnote" style="margin-top:0">Пока пусто — добавьте ${e.kind === "work" ? "рабочие дни" : "занятия"} ниже.</div>`;
    const a = e.add;
    h += `<div class="section-h">Добавить ${e.kind === "work" ? "рабочие часы" : "занятие"}</div>
      <div class="wdpick">${WD.map((l, i) => `<button class="${a.wds.includes(i + 1) ? "on" : ""}" data-act="sedWd" data-d="${i + 1}">${l}</button>`).join("")}</div>
      <div class="group">
        <label class="row"><div class="grow">Название</div><input class="sed-in" data-f="add.title" maxlength="80" value="${esc(a.title)}" placeholder="${esc({ uni: "Математический анализ", school: "Алгебра", work: "Работа", other: "Бассейн" }[e.kind])}"></label>
        <label class="row"><div class="grow">Начало</div><input class="rv-time" data-f="add.start" type="time" value="${a.start}"></label>
        <label class="row"><div class="grow">Конец</div><input class="rv-time" data-f="add.end" type="time" value="${a.end}"></label>
      </div>
      ${e.kind === "uni" || e.items.some((x) => x.parity) ? `<div class="segmented" style="margin-top:10px">${[[null, "Каждую неделю"], ["odd", "Нечётные"], ["even", "Чётные"]].map(([k, l]) => `<button class="${a.parity === k ? "on" : ""}" data-act="sedParity" data-p="${k ?? ""}">${l}</button>`).join("")}</div>` : `<div style="height:10px"></div>`}
      <button class="btn tinted" data-act="sedAdd">Добавить${a.wds.length > 1 ? ` на ${a.wds.length} ${plural(a.wds.length, "день", "дня", "дней")}` : ""}</button>`;
    if (e.items.some((x) => x.parity)) {
      h += `<div class="section-h">Эта неделя</div>
        <div class="segmented">${[["odd", "Нечётная"], ["even", "Чётная"]].map(([k, l]) => `<button class="${(e.this_week || "odd") === k ? "on" : ""}" data-act="sedWeek" data-w="${k}">${l}</button>`).join("")}</div>`;
    }
    h += `<div class="section-h">Сроки</div><div class="group">
      <label class="row"><div class="grow">Действует с</div><input class="rv-time" data-f="from" type="date" value="${e.from || ""}"></label>
      <label class="row"><div class="grow">по</div><input class="rv-time" data-f="to" type="date" value="${e.to || ""}"></label></div>
      <div class="footnote">Необязательно. Для учёбы — даты семестра: после них занятия пропадут сами.</div>`;
  }
  if (e.id && e.subjects?.length) {
    h += `<div class="section-h">Как быть на занятиях</div>
      <div class="group">${e.subjects.map((p) => `<div class="row" style="display:block"><div class="t" style="font-size:15px">${esc(p.short)}</div>
        <div class="rate">${set.map(([k, l]) => `<button class="r${k} ${String(p.rating) === k ? "on" : ""}" data-act="rate" data-key="${esc(p.key)}" data-r="${k}">${l}</button>`).join("")}</div></div>`).join("")}</div>
      <div class="footnote">Не иду — время свободно. ${set[1][1]} — можно делать свои дела. Мелочи — только задачи до 15 минут с телефона. ${set[3][1]} — время занято. Без оценки — «${set[3][1].toLowerCase()}». На один день — тапом по занятию в «План → День».</div>`;
  }
  if (S.sedError) h += `<p class="gate-err" style="margin:12px 4px 0">${esc(S.sedError)}</p>`;
  h += `<div style="height:14px"></div><button class="btn primary" data-act="sedSave" ${S.sedBusy ? "disabled" : ""}>${S.sedBusy ? (e.type === "ics" ? "Загружаю календарь…" : "Сохраняю…") : "Сохранить"}</button>`;
  if (e.id) h += `<div style="height:10px"></div><button class="btn red-t" data-act="sedDelete">${S.sedConfirm ? "Точно удалить?" : "Удалить расписание"}</button>`;
  return h + `</div>`;
}

/** Шторка расписания: перерисовка без потери прокрутки */
function schedSheet() {
  const sh = $("#sheet"), keep = !$("#sheetWrap").hidden && $("#sheet .sed");
  const top = sh.scrollTop;
  if (keep) { sh.innerHTML = `<div class="grabber"></div>${schedSheetHtml()}`; sh.scrollTop = top; }
  else openSheet(schedSheetHtml());
  sh.querySelectorAll(".sed [data-f]").forEach((el) => el.addEventListener("input", () => {
    const f = el.dataset.f, v = el.value;
    if (f.startsWith("add.")) S.sed.add[f.slice(4)] = v;
    else if (f === "commute_min") S.sed.commute_min = Math.max(0, Math.min(240, Math.round(+v || 0)));
    else S.sed[f] = (f === "from" || f === "to") ? v || null : v;
  }));
}

/** Блок дня по ключу, а не по номеру: после «не иду» дорога пропадает и номера сдвигаются */
const blockKey = (x) => `${x.kind}|${x.source || ""}|${x.key || x.title}|${x.start}`;

/** Шторка занятия в «План → День»: только этот день или всегда; «сегодня из дома» */
function blockSheet(k) {
  const d = S.today, x = d?.items.find((y) => blockKey(y) === k);
  if (!x) return closeSheet();
  S.blockK = k;
  const sc = (d.scheds || []).find((y) => y.source === x.source);
  const isToday = d.day_key === dayKey(new Date());
  const dayWord = isToday ? "Сегодня" : "В этот день";
  const home = sc && sc.commute > 0 ? `<div class="group" style="margin-top:14px"><button class="row" data-act="markHome" data-source="${esc(x.source)}" data-on="${sc.home ? "" : "1"}">
      <div class="grow"><div class="t">${dayWord} из дома</div><div class="s">${esc(sc.name)}: без дороги ${sc.commute} мин туда и обратно</div></div>
      <span class="check ${sc.home ? "on" : ""}">${I.check}</span></button></div>` : "";
  if (x.kind === "commute") {
    return openSheet(`<div class="blk"><div class="sheet-top"><h3>${esc(x.title[0].toUpperCase() + x.title.slice(1))}</h3><button class="link" data-act="closeSheet">Готово</button></div>
      <div class="footnote" style="margin-top:0">${hm(x.start)}–${hm(x.end)} · в дороге — только мелочи с телефона</div>${home}</div>`);
  }
  const set = ratingSet(x.sched), mark = x.mark ?? null, perm = x.rating ?? (x.ask === false ? 3 : null);
  openSheet(`<div class="blk"><div class="sheet-top"><h3 style="margin-right:8px">${esc(x.title)}</h3><button class="link" data-act="closeSheet">Готово</button></div>
    <div class="footnote" style="margin-top:0">${hm(x.start)}–${hm(x.end)}${sc ? ` · ${esc(sc.name)}` : ""}</div>
    <div class="section-h">${dayWord}</div>
    <div class="rate big">${set.map(([k, l]) => `<button class="r${k} ${String(mark) === k ? "on" : ""}" data-act="markBlock" data-r="${k}">${l}</button>`).join("")}</div>
    ${mark !== null ? `<button class="link" style="margin:10px 4px 0" data-act="markBlock" data-r="">Как обычно — ${esc((set[perm ?? 3] || set[3])[1].toLowerCase())}</button>` : ""}
    ${home}
    <div class="section-h">Всегда</div>
    <div class="rate">${set.map(([k, l]) => `<button class="r${k} ${String(perm) === k ? "on" : ""}" data-act="rate" data-key="${esc(x.key)}" data-r="${k}">${l}</button>`).join("")}</div>
    <div class="footnote">«${dayWord}» меняет только ${isToday ? "сегодняшний день" : "этот день"}. «Всегда» — для всех занятий «${esc(x.title)}».</div></div>`);
}

async function sendMark(body) {
  try {
    await api("schedules/mark", { body: { date: S.today.day_key, ...body } });
    invalidate("now", "day");
    await load("day");
    if (!$("#sheetWrap").hidden && $("#sheet .blk")) blockSheet(S.blockK);
  } catch (e) { fail(e); }
}


// ---------- Статистика ----------
const daysWord = (n) => { const a = n % 10, b = n % 100; return a === 1 && b !== 11 ? "день" : a >= 2 && a <= 4 && (b < 12 || b > 14) ? "дня" : "дней"; };
const RES = {
  done: ["var(--green)", I.check, "Готово"], part: ["var(--blue)", I.half, "Частично"], stuck: ["var(--orange)", I.wall, "Застрял"],
  abort: ["var(--red)", I.xmark, "Прервал"], live: ["var(--blue)", I.play, "Идёт"], work: ["var(--indigo)", I.clock, "Работа"],
};
const statsNow = () => (S.stats && S.stats.offset === 0 ? S.stats : null);
// Минуты фокуса сегодня, вместе с идущим таймером
function todayFocus() {
  const st = statsNow();
  if (!st) return null;
  const live = (S.now?.mode === "focus" ? Math.floor(workedSec(S.now) / 60) : 0) + shelf().reduce((a, x) => a + Math.floor(x.worked / 60), 0)
    + par().reduce((a, x) => a + Math.floor((nowSec() - x.s) / 60), 0) + (S.now?.work ? Math.floor(workSec(S.now.work) / 60) : 0);
  return { min: st.streaks.work.today_min + live, goal: st.goal_min };
}

function streakChip() {
  const w = statsNow()?.streaks.work;
  if (!w || (!w.current && !w.today)) return "";
  return `<button class="schip ${w.today ? "on" : ""}" data-tab="stats" aria-label="Серия фокуса: ${w.current} ${daysWord(w.current)}"><span class="fl">🔥</span>${w.current}</button>`;
}

function streakCards(s) {
  const w = s.work, pct = Math.min(100, Math.round((w.today_min / s.goal_min) * 100));
  const focus = `<button class="scard" data-act="goalSheet">
    <div class="sc-top"><span class="fl ${w.today ? "on" : ""}">🔥</span><span class="sc-n">${w.current}</span><span class="sc-u">${daysWord(w.current)}</span></div>
    <div class="sc-t">Фокус</div>
    <div class="sc-bar ${w.today ? "full" : ""}"><i style="width:${pct}%"></i></div>
    <div class="sc-s">${w.today ? "сегодня засчитан ✓" : s.off_today ? "сегодня выходной 🌴" : `сегодня ${hmin(w.today_min)} из ${hmin(s.goal_min)}`}</div>
  </button>`;
  const reg = s.regular.map((r) => {
    const dots = r.last.slice(-7).map((d, i, a) => {
      const cls = d.total && d.done >= d.total ? "f" : d.done ? "h" : "";
      return `<i class="${cls}${i === a.length - 1 ? " now" : ""}"></i>`;
    }).join("");
    return `<button class="scard" data-act="openTemplate" data-id="${r.id}">
      <div class="sc-top"><span class="fl ${r.today ? "on" : ""}">🔥</span><span class="sc-n">${r.current}</span><span class="sc-u">${daysWord(r.current)}</span></div>
      <div class="sc-t">${esc(r.title)}</div>
      <div class="dots" aria-label="последние 7 дней">${dots}</div>
      <div class="sc-s">сегодня ${r.today_done} из ${r.today_total}${r.best > r.current ? ` · рекорд ${r.best}` : ""}</div>
    </button>`;
  }).join("");
  return `<div class="scards">${focus}${reg}</div>`;
}

function weekChart(st) {
  const W = 340, H = 156, top = 32, bottom = 22, plotH = H - top - bottom, slot = W / 7, bw = Math.min(26, slot * 0.5);
  const vals = st.days.map((d) => d.min + d.live_min);
  const max = Math.max(st.goal_min * 1.25, ...vals, 1);
  const y = (v) => top + plotH - (v / max) * plotH;
  const sel = st.days.find((d) => d.key === S.statsDay) || st.days.find((d) => d.today) || st.days[6];
  let g = "";
  // Сетка: цель дня — пунктир
  const gy = y(st.goal_min);
  g += `<line x1="0" x2="${W}" y1="${top + plotH}" y2="${top + plotH}" class="axis"/>`;
  g += `<line x1="0" x2="${W}" y1="${gy}" y2="${gy}" class="goal"/>`;
  st.days.forEach((d, i) => {
    const cx = slot * i + slot / 2, x = cx - bw / 2;
    if (d.key === sel.key) g += `<rect x="${slot * i + 3}" y="2" width="${slot - 6}" height="${H - 4}" rx="10" class="selbg"/>`;
    const bar = (v0, v1, cls) => {
      if (v1 <= v0) return "";
      const y0 = y(v0), y1 = y(v1), h = Math.max(2, y0 - y1), r = Math.min(4, h, bw / 2);
      // Скруглён только верх; столбик стоит на оси
      return `<path class="${cls}" d="M${x},${y0} V${y0 - h + r} Q${x},${y0 - h} ${x + r},${y0 - h} H${x + bw - r} Q${x + bw},${y0 - h} ${x + bw},${y0 - h + r} V${y0} Z"/>`;
    };
    g += bar(0, d.min, "bar");
    if (d.live_min) g += bar(d.min, d.min + d.live_min, "bar live");
    // У выбранного дня — время в часах и минутах, 🔥 над ним; подпись не вылезает за края у пн и вс
    const labeled = d.key === sel.key && vals[i] > 0, vy = y(vals[i]);
    if (labeled) g += `<text x="${Math.min(W - 26, Math.max(26, cx))}" y="${vy - 5}" class="val-t" text-anchor="middle">${hshort(vals[i])}</text>`;
    if (d.met) g += `<text x="${cx}" y="${labeled ? vy - 21 : vy - 4}" class="met" text-anchor="middle">🔥</text>`;
    else if (d.off) g += `<text x="${cx}" y="${labeled ? vy - 21 : vy - 4}" class="met" text-anchor="middle">🌴</text>`;
    const wd = fmt({ weekday: "short" }).format(new Date(d.date)).replace(".", "");
    g += `<text x="${cx}" y="${H - 6}" class="wd ${d.today ? "today" : ""}" text-anchor="middle">${esc(wd[0].toUpperCase() + wd.slice(1))}</text>`;
    g += `<rect x="${slot * i}" y="0" width="${slot}" height="${H}" fill="transparent" data-act="statsDay" data-key="${d.key}" ${d.future ? 'class="fut"' : ""}><title>${esc(dayTitle(d))}: ${hmin(vals[i])}</title></rect>`;
  });
  return `<svg class="wchart" viewBox="0 0 ${W} ${H}" role="img" aria-label="Фокус по дням недели">${g}</svg>`;
}

const dayTitle = (d) => { const s = fmt({ weekday: "long", day: "numeric", month: "long" }).format(new Date(d.date)); return s[0].toUpperCase() + s.slice(1); };

function weekLabel(st) {
  const a = new Date(st.days[0].date), b = new Date(st.days[6].date);
  const same = fmt({ month: "long" }).format(a) === fmt({ month: "long" }).format(b);
  const range = same ? `${fmt({ day: "numeric" }).format(a)}–${fmt({ day: "numeric", month: "long" }).format(b)}` : `${fmt({ day: "numeric", month: "short" }).format(a)} – ${fmt({ day: "numeric", month: "short" }).format(b)}`;
  return st.offset === 0 ? `Эта неделя · ${range}` : st.offset === 1 ? `Прошлая неделя · ${range}` : range;
}

function sessRow(x, day, sub) {
  const [c, ic, l] = RES[x.result] || RES.done;
  const live = x.result === "live";
  // «Работа» — без подписи итога: итога по задаче у неё нет
  const res = live ? (x.paused ? "на паузе" : "идёт") : x.result === "work" ? null : l.toLowerCase();
  return `<button class="row jrow ${sub ? "jsub" : ""}" ${live ? "" : `data-act="sessionSheet" data-id="${x.id}" data-day="${day}"`}>
      <div class="jt">${sub ? "" : `${hm(x.start)}<span>${live ? (x.paused ? "пауза" : "сейчас") : hm(x.end)}</span>`}</div>
      <span class="ric ${sub ? "sub" : ""} ${live && !x.paused ? "pulse" : ""}" style="background:${live && x.paused ? "var(--gray)" : c}">${live && x.paused ? I.pause : ic}</span>
      <div class="grow"><div class="t">${esc(x.title)}</div><div class="s">${[x.project, res].filter(Boolean).map(esc).join(" · ")}</div></div>
      <span class="val">${hmin(x.min)}</span>${live ? "" : I.chev}</button>`;
}

function renderStats() {
  const st = S.stats && S.stats.offset === S.statsWeek ? S.stats : null;
  const right = `<div class="navbtns"><button class="icon-btn nb" data-act="statsWeek" data-d="1" aria-label="Прошлая неделя">${I.chev.replace('class="chev"', 'class="flip"')}</button><button class="icon-btn nb" data-act="statsWeek" data-d="-1" ${S.statsWeek ? "" : "disabled"} aria-label="Следующая неделя">${I.chev.replace('class="chev"', "")}</button></div>`;
  let h = nav("Статистика", st ? weekLabel(st) : "", right);
  if (!st) return h + `<div class="skeleton"><div class="sk" style="height:90px"></div><div class="sk" style="height:150px"></div><div class="sk"></div></div>`;
  if (S.statsWeek === 0) h += streakCards(st.streaks);

  const w = st.week;
  h += `<div class="section-h">Фокус</div><div class="group chart-card">
    <div class="big-n">${w.total_min ? hmin(w.total_min) : "0 мин"}</div>
    <div class="big-s">${w.total_min ? `в среднем ${hmin(w.avg_min)} в день` : "Нажми «Начать» на задаче или «Я работаю» — время пойдёт сюда"}<span class="goal-k"><i></i>цель ${hmin(st.goal_min)}</span></div>
    ${weekChart(st)}</div>`;
  h += `<div class="stiles">
    <div class="stile"><div class="n">${w.done}</div><div class="l">сделано</div></div>
    <div class="stile"><div class="n">${w.sessions}</div><div class="l">${w.sessions % 10 === 1 && w.sessions % 100 !== 11 ? "сессия" : [2, 3, 4].includes(w.sessions % 10) && ![12, 13, 14].includes(w.sessions % 100) ? "сессии" : "сессий"}</div></div>
    <div class="stile"><div class="n">${w.avg_session ? hmin(w.avg_session) : "—"}</div><div class="l">средняя</div></div></div>`;

  if (w.by_project.length) {
    const top = Math.max(...w.by_project.map((p) => p.min), 1);
    h += `<div class="section-h">По проектам</div><div class="group">${w.by_project.map((p) => `<div class="row prow">
      <span class="dot" style="background:${projColor(p.project)}"></span>
      <div class="grow"><div class="t">${esc(p.project ? projName(p.project) : "Без проекта")}</div>
        <div class="pbar"><i style="width:${Math.round((p.min / top) * 100)}%;background:${projColor(p.project)}"></i></div></div>
      <div class="pv"><div>${p.min ? hmin(p.min) : "—"}</div><div class="s">${p.done ? `${p.done} ✓` : ""}</div></div></div>`).join("")}</div>`;
  }

  // Что делал в выбранный день; доли одной работы «Я работаю» — одним блоком
  const d = st.days.find((x) => x.key === S.statsDay) || st.days.find((x) => x.today) || st.days[6];
  const works = new Map(), items = [];
  for (const x of d.sessions) {
    if (!x.group) { items.push({ ...x, kind: "s", sort: x.start }); continue; }
    if (!works.has(x.group)) { const g = { kind: "g", sort: x.start, start: x.start, end: x.end, list: [] }; works.set(x.group, g); items.push(g); }
    const g = works.get(x.group);
    g.list.push(x);
    if (x.end > g.end) g.end = x.end;
  }
  // Работа без отметок — обычная строка «Работа»
  for (const g of works.values()) if (g.list.length === 1 && !g.list[0].task_id) Object.assign(g, g.list[0], { kind: "s" });
  items.push(...d.marks.map((x) => ({ ...x, kind: "m", sort: x.at })));
  items.sort((a, b) => a.sort.localeCompare(b.sort));
  const dayMin = d.min + d.live_min;
  h += `<div class="section-h">${esc(dayTitle(d))}${dayMin ? ` · ${hmin(dayMin)}` : ""}</div>`;
  if (!items.length) h += `<div class="group"><div class="row"><div class="grow" style="color:var(--label2)">${d.future ? "Ещё не наступил" : "Ничего не записано"}</div></div></div>`;
  else h += `<div class="group">${items.map((x) => {
    if (x.kind === "m") return `<div class="row jrow"><div class="jt">${hm(x.at)}</div><span class="ric" style="background:var(--green)">${I.check}</span>
      <div class="grow"><div class="t">${esc(x.title)}</div><div class="s">${x.project ? `${esc(x.project)} · ` : ""}отмечено без таймера</div></div></div>`;
    if (x.kind === "g") {
      const min = x.list.reduce((a, y) => a + y.min, 0), projs = [...new Set(x.list.map((y) => y.project).filter(Boolean))];
      return `<div class="row jrow jwork"><div class="jt">${hm(x.start)}<span>${hm(x.end)}</span></div><span class="ric" style="background:var(--indigo)">${I.clock}</span>
        <div class="grow"><div class="t">Работа</div><div class="s">${esc([`${x.list.length} ${plural(x.list.length, "доля", "доли", "долей")}`, ...projs].join(" · "))}</div></div>
        <span class="val">${hmin(min)}</span></div>${x.list.map((y) => sessRow(y, d.key, true)).join("")}`;
    }
    return sessRow(x, d.key, false);
  }).join("")}</div>`;

  if (st.estimate) {
    const r = st.estimate.ratio, txt = r >= 1.15 ? `Задачи занимают в ${String(r).replace(".", ",")} раза больше оценки` : r <= 0.85 ? `Задачи идут быстрее оценки: ×${String(r).replace(".", ",")}` : "Оценки точные — в пределах 15%";
    h += `<div class="section-h">Оценки</div><div class="group"><div class="row"><div class="grow">${esc(txt)}</div><span class="val">${st.estimate.n} задач</span></div></div>
      <div class="footnote">По задачам с таймером за 30 дней. Отметки «Готово» за минуту не считаются.</div>`;
  }
  h += `<div class="section-h">Серия фокуса</div><div class="group">
    <button class="row" data-act="goalSheet"><div class="grow">Цель дня</div><span class="val">${hmin(st.goal_min)} фокуса</span>${I.chev}</button>
    <div class="row"><div class="grow">Рекорд</div><span class="val">${st.streaks.work.best} ${daysWord(st.streaks.work.best)}</span></div>
    <button class="row" data-act="offSheet"><div class="grow">Выходной</div><span class="val">${esc(offVal())}</span>${I.chev}</button></div>
    <div class="footnote">День засчитывается, когда по таймеру набралась цель. Регулярное дело — когда сделаны все его повторы за день. Вечером, за 2 часа до тихих часов, напомню, если серия под угрозой. В выходной серия не прерывается.</div>`;
  const u = st.usage;
  h += `<div class="footnote" style="margin-top:18px">За 14 дней: «Сейчас» открывал ${u.now_days} из 14 дн. · записано задач ${u.captured} · отказов ${u.rejected}.</div>`;
  return h;
}

function goalSheet() {
  const st = S.stats;
  if (!st) return;
  const opts = st.goal_options || [30, 60, 90, 120, 180, 240], cur = st.goal_min, lim = st.goal_custom || { min: 10, max: 960, step: 5 };
  const mark = `<span class="val" style="color:var(--blue)">${I.check.replace("<svg", '<svg style="width:18px;height:18px"')}</span>`;
  const own = !opts.includes(cur);
  const h = Math.floor(cur / 60), m = cur % 60;
  const hours = Array.from({ length: Math.floor(lim.max / 60) + 1 }, (_, i) => `<option value="${i}" ${i === h ? "selected" : ""}>${i} ч</option>`).join("");
  const mins = Array.from({ length: 60 / lim.step }, (_, i) => i * lim.step).map((x) => `<option value="${x}" ${x === m ? "selected" : ""}>${x} мин</option>`).join("");
  openSheet(`<div class="sheet-top"><h3>Цель дня</h3><button class="link" data-act="closeSheet">Готово</button></div>
    <div class="group">${opts.map((x) => `<button class="row" data-act="setGoal" data-min="${x}"><div class="grow">${hmin(x)} фокуса</div>${x === cur ? mark : ""}</button>`).join("")}
      ${own ? `<div class="row"><div class="grow">Своё: ${hmin(cur)} фокуса</div>${mark}</div>` : ""}</div>
    <div class="section-h">Своё время</div>
    <div class="group"><div class="row goal-own">
      <select id="goalH" class="goal-sel" aria-label="Часы">${hours}</select>
      <select id="goalM" class="goal-sel" aria-label="Минуты">${mins}</select>
      <div class="grow"></div><button class="link" data-act="setGoalOwn">Сохранить</button>
    </div></div>
    <div class="footnote">Считается время по таймеру: «Начать» → «Готово» и «Я работаю». Серия — дни подряд, когда цель набрана. Начни с цели, которую реально держать каждый день.</div>`);
}

async function saveGoal(min) {
  closeSheet();
  try { S.statsWeek = 0; S.stats = await api("stats/goal", { body: { min } }); saveCache(); render(); toast(`<b>Цель дня: ${hmin(min)}</b>Серия пересчитана`, 2200); } catch (e) { fail(e); }
}

let sessEdit = null;
function sessionSheet(id, day) {
  const d = S.stats?.days.find((x) => x.key === day);
  const x = d?.sessions.find((s) => s.id === id);
  if (!x) return;
  sessEdit = { id, min: x.min, start: Date.parse(x.start), result: x.result, was: x.result, wasMin: x.min, share: !!x.group };
  // Доля «Я работаю»: идёт вместе со всей работой, конец на месте; у времени без задачи итога нет
  const noRes = x.result === "work" || !x.task_id;
  openSheet(`<div class="sheet-top"><h3 style="margin-right:8px">${esc(x.title)}</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <div class="group">
      <div class="row"><div class="grow">${x.group ? "Работа" : "Начало"}</div><span class="val">${x.group ? `${hm(x.start)}–${hm(x.end)}` : hm(x.start)}</span></div>
    </div>
    ${noRes ? "" : `<div class="section-h">Итог</div>
    <div class="segmented res-seg" role="radiogroup">${["done", "part", "stuck", "abort"].map((k) => {
      const [c, ic, l] = RES[k];
      return `<button role="radio" aria-checked="${k === x.result}" class="${k === x.result ? "on" : ""}" data-act="sessRes" data-r="${k}"><span class="ric sm" style="background:${c}">${ic}</span>${l}</button>`;
    }).join("")}</div>
    <div class="footnote" id="sessResNote" style="margin-top:-6px">${resNote(x.result, x.result)}</div>`}
    <div class="section-h">${x.group ? "Сколько ушло на это" : "Сколько работал"}</div>
    <div class="stepper"><button class="icon-btn" data-act="sessStep" data-d="-5" aria-label="Меньше на 5 минут">−</button>
      <div class="sv"><div id="sessMin">${hmin(x.min)}</div><div class="s" id="sessEnd">${x.group ? "" : `до ${hm(new Date(sessEdit.start + x.min * 60000).toISOString())}`}</div></div>
      <button class="icon-btn" data-act="sessStep" data-d="5" aria-label="Больше на 5 минут">+</button></div>
    <div style="height:14px"></div>
    <button class="btn primary" data-act="sessSave">Сохранить</button>
    <div style="height:10px"></div>
    <button class="btn red-t" data-act="sessDrop">Убрать из статистики</button>
    <div class="footnote">${x.group ? "Время работы делилось поровну между отмеченным — поправь, сколько на самом деле ушло на это." : "Забыл остановить таймер — поправь длительность: начало останется на месте."}</div>`);
}
// Что станет с задачей при смене итога
function resNote(was, to) {
  if (to === was) return "Можно поменять, если нажал не то.";
  if (to === "done") return "Задача отметится сделанной.";
  if (was === "done") return "Задача вернётся в работу, если других «Готово» по ней нет.";
  return "Задача останется в работе.";
}
function sessRes(r) {
  if (!sessEdit) return;
  sessEdit.result = r;
  document.querySelectorAll(".res-seg button").forEach((b) => { const on = b.dataset.r === r; b.classList.toggle("on", on); b.setAttribute("aria-checked", on); });
  $("#sessResNote").textContent = resNote(sessEdit.was, r);
}
function sessStep(d) {
  if (!sessEdit) return;
  const m = sessEdit.min;
  sessEdit.min = Math.max(1, Math.min(720, d < 0 && m <= 5 ? m - 1 : Math.round((m + d) / 5) * 5 || 1));
  $("#sessMin").textContent = hmin(sessEdit.min);
  if (!sessEdit.share) $("#sessEnd").textContent = `до ${hm(new Date(sessEdit.start + sessEdit.min * 60000).toISOString())}`;
}
async function sessSave(min) {
  if (!sessEdit) return;
  const { id, result, was, wasMin } = sessEdit;
  closeSheet();
  const body = min === null ? { min: null } : { ...(min !== wasMin ? { min } : {}), ...(result !== was ? { result } : {}) };
  if (min !== null && !Object.keys(body).length) return;
  try {
    const r = await api(`sessions/${id}`, { body });
    const bits = [body.min ? hmin(body.min) : null, body.result ? `итог — ${RES[body.result][2].toLowerCase()}` : null,
      r.task_status === "done" && body.result === "done" ? "задача сделана" : r.task_status === "active" && was === "done" ? "задача снова в работе" : null].filter(Boolean);
    toast(min === null ? "<b>Убрал из статистики</b>" : `<b>Сохранил</b>${esc(bits.join(" · "))}`, 2600);
    invalidate("tasks", "day", "now");
    await load("stats");
  } catch (e) { fail(e); }
}

// Похвала после «Готово»: цель дня или серия регулярного дела
function cheerToast(r, title) {
  if (r?.cheer) { toast(`<b>${esc(r.cheer)}</b>${title ? esc(title) : ""}`, 4200); return true; }
  return false;
}

// ---------- Уведомления (Web Push) ----------
const isIOS = /iPhone|iPad|iPod/.test(navigator.userAgent) || (navigator.platform === "MacIntel" && navigator.maxTouchPoints > 1);
const standalone = () => navigator.standalone === true || matchMedia("(display-mode: standalone)").matches;
const pushSupported = () => "serviceWorker" in navigator && "PushManager" in window && "Notification" in window;

async function currentSub() {
  if (!pushSupported()) return null;
  try { const reg = await navigator.serviceWorker.getRegistration(); return (await reg?.pushManager.getSubscription()) || null; } catch { return null; }
}

function pushSection() {
  const p = S.push;
  let body;
  if (!p) body = `<div class="row"><div class="grow" style="color:var(--label2)">Проверяю…</div></div>`;
  else if (!p.enabled) body = `<div class="row"><div class="grow">Уведомления</div><span class="val">не настроены на сервере</span></div>`;
  else if (isIOS && !standalone()) body = `<div class="row"><div class="grow">Сначала добавь на экран «Домой»</div><span class="val">iOS</span></div>`;
  else if (!pushSupported()) body = `<div class="row"><div class="grow">Этот браузер не умеет push</div></div>`;
  else if (S.pushSub) body = `<div class="row"><div class="grow">На этом устройстве</div><span class="val" style="color:var(--green)">включены ✓</span></div>
      <button class="row" data-act="pushTest"><div class="grow" style="color:var(--blue)">Прислать тестовое</div></button>
      <button class="row" data-act="pushOff"><div class="grow" style="color:var(--red)">Выключить</div></button>`;
  else if (Notification.permission === "denied") body = `<div class="row"><div class="grow">Запрещены</div><span class="val">Настройки → Уведомления</span></div>`;
  else body = `<button class="row" data-act="pushOn"><div class="grow" style="color:var(--blue);font-weight:600">Включить уведомления</div>${I.chev}</button>`;
  return `<div class="section-h">Уведомления</div><div class="group">${body}</div>
    <div class="footnote">Пришлю: когда подходит время регулярного дела («пора выложить рилс») — и дальше каждые 5 минут, пока не отметишь «Уже сделал», не начнёшь или не отложишь; за 2 часа до жёсткого срока, утренний план и проверку ожиданий. В тихие часы молчу.${isIOS && !standalone() ? " На iPhone push работает только у приложения с экрана «Домой» (iOS 16.4+): открой его оттуда и включи здесь." : ""}</div>`;
}

function b64u(s) {
  const pad = "=".repeat((4 - (s.length % 4)) % 4);
  const raw = atob((s + pad).replace(/-/g, "+").replace(/_/g, "/"));
  return Uint8Array.from(raw, (c) => c.charCodeAt(0));
}

async function pushOn() {
  try {
    // Разрешение — первым же действием по нажатию, иначе iOS не покажет запрос
    const perm = await Notification.requestPermission();
    if (perm !== "granted") { render(); return toast("<b>Уведомления не разрешены</b>Можно включить позже в настройках."); }
    const reg = (await navigator.serviceWorker.getRegistration()) || (await navigator.serviceWorker.register("sw.js"));
    await navigator.serviceWorker.ready;
    const sub = (await reg.pushManager.getSubscription()) || (await reg.pushManager.subscribe({ userVisibleOnly: true, applicationServerKey: b64u(S.push.key) }));
    await api("push/subscribe", { body: sub.toJSON() });
    S.pushSub = sub;
    render();
    toast("<b>Уведомления включены</b>Проверь: «Прислать тестовое».", 3000);
  } catch (e) { fail(e); }
}

// ---------- Ввод: текст и голос ----------
const input = $("#composeInput"), sendBtn = $("#sendBtn"), micBtn = $("#micBtn"), compose = $("#compose");
micBtn.innerHTML = I.mic;
sendBtn.innerHTML = I.up;
function autosize() {
  // Пустое поле — одна строка (иначе браузер меряет вместе с плейсхолдером)
  input.style.height = "auto";
  if (input.value) input.style.height = Math.min(120, input.scrollHeight) + "px";
  const has = input.value.trim().length > 0;
  sendBtn.hidden = !has;
  micBtn.hidden = has;
}
input.addEventListener("input", autosize);
// ---------- Клавиатура ----------
// iOS не всегда сдвигает страницу к полю ввода — тогда клавиатура закрывает поле в шторке или строку ввода.
// Высота закрытой клавиатурой части экрана — в --kb, видимая часть начинается с --vvt: шторка встаёт ровно
// в видимую часть, строка ввода — над клавиатурой, поле в шторке прокручивается так, чтобы было видно его и кнопку под ним.
const vv = window.visualViewport;
const typing = () => {
  const a = document.activeElement;
  return !!a && (a.tagName === "TEXTAREA" || (a.tagName === "INPUT" && !/^(button|checkbox|radio|range|submit)$/.test(a.type)));
};
let kbOn = false;
function syncKb() {
  const kb = vv && typing() ? Math.max(0, Math.round(document.documentElement.clientHeight - vv.offsetTop - vv.height)) : 0;
  const on = kb > 24;
  const root = document.documentElement.style;
  root.setProperty("--kb", on ? `${kb}px` : "0px");
  root.setProperty("--vvt", on ? `${Math.max(0, Math.round(vv.offsetTop))}px` : "0px");
  document.body.classList.toggle("kb", on);
  if (on || kbOn !== on) requestAnimationFrame(revealField);
  kbOn = on;
}
// Поле в шторке и первая кнопка после него — в видимой части шторки
function revealField() {
  const el = document.activeElement, sh = el?.closest?.(".sheet");
  if (!sh || !typing()) return;
  const btn = [...sh.querySelectorAll(".btn")].find((b) => el.compareDocumentPosition(b) & Node.DOCUMENT_POSITION_FOLLOWING);
  const r = el.getBoundingClientRect(), box = sh.getBoundingClientRect();
  const bottom = Math.max(r.bottom, btn ? btn.getBoundingClientRect().bottom : 0) + 12;
  const down = Math.min(bottom - box.bottom, r.top - box.top - 12); // поле не уходит за верх шторки
  if (down > 0) sh.scrollTop += down;
  else if (r.top < box.top + 8) sh.scrollTop -= box.top + 8 - r.top;
}
vv?.addEventListener("resize", syncKb);
vv?.addEventListener("scroll", syncKb);
document.addEventListener("focusin", () => { if (typing()) [0, 120, 350, 700].forEach((ms) => setTimeout(syncKb, ms)); });
document.addEventListener("focusout", () => {
  setTimeout(() => { syncKb(); healViewport(); }, 150);
  setTimeout(healViewport, 600);
});

// После клавиатуры iOS оставляет страницу сдвинутой (и в режиме «На экран Домой» — укороченной).
// Возвращаем страницу на место и заставляем WebKit перемерить экран: таб-бар и поле снова внизу.
let maxVH = innerHeight;
addEventListener("resize", () => { if (!typing()) maxVH = Math.max(maxVH, innerHeight); });
function healViewport() {
  if (typing()) return;
  if (scrollY || document.documentElement.scrollTop) scrollTo(0, 0);
  if (maxVH - innerHeight <= 4) return;
  const top = view.scrollTop;
  view.style.display = "none";
  void view.offsetHeight; // синхронный пересчёт раскладки
  view.style.display = "";
  view.scrollTop = top;
}
vv?.addEventListener("resize", () => { if (!typing()) setTimeout(healViewport, 150); });
// Enter в названии своей задачи — сразу старт
document.addEventListener("keydown", (e) => { if (e.target?.id === "ownTitle" && e.key === "Enter" && !e.isComposing) { e.preventDefault(); ownGo(); } });

input.addEventListener("keydown", (e) => { if (e.key === "Enter" && !e.shiftKey && !e.isComposing) { e.preventDefault(); compose.requestSubmit(); } });

// l — запись сделанного в статистику: сколько минут и когда закончил
const loggedText = (l) => [l?.min ? hmin(l.min) : null, l && Date.now() - Date.parse(l.at) > 5 * 60000 ? `закончил в ${hm(l.at)}` : null].filter(Boolean).join(" · ");
const taskLine = (t, l) => `<div class="li">• ${esc(t.title)}${t.status === "template" ? ` — ${esc((t.times || []).join(", "))} каждый день` : t.status === "waiting" ? " — жду ответа" : t.status === "inbox" ? " — во входящие"
  : t.status === "done" ? ` — сделано${[t.project, loggedText(l)].filter(Boolean).map((x) => ` · ${esc(x)}`).join("")}` : ""}</div>`;

function showCapture(r, heard) {
  const head = heard ? `<div class="li">🎙 «${esc(heard.length > 160 ? heard.slice(0, 159) + "…" : heard)}»</div>` : "";
  // Правка задачи на экране — карточка обновляется сразу, таймер не сбрасывается
  if (r.now) { S.nowSeq++; S.now = r.now; S.stale.now = false; saveCache(); }
  if (r.intent === "now") { setTab("now"); return; }
  if (r.intent === "list") { setTab("tasks"); return; }
  const lg = new Map((r.logged || []).map((l) => [l.id, l]));
  const line = (t) => taskLine(t, lg.get(t.id));
  const cheerLine = r.cheer && r.intent !== "done" ? `<div class="li" style="margin-top:6px">${esc(r.cheer)}</div>` : "";
  const more = r.created?.length ? `<div class="li" style="margin-top:6px">Ещё записал:</div>${r.created.map(line).join("")}` : "";
  const allDone = r.tasks?.length && r.tasks.every((t) => t.status === "done");
  if (r.intent === "add") toast(`<b>${allDone ? "Записал сделанное" : "Записал"}${r.tasks.length > 1 ? ` · ${r.tasks.length}` : ""}</b>${head}${r.tasks.map(line).join("")}${r.note ? `<div class="li">${esc(r.note)}</div>` : ""}${cheerLine}`, 5200);
  else if (r.intent === "update") toast(`<b>Поправил</b>${head}<div class="li">${esc(r.reply || "")}</div>${more}${cheerLine}`, 5200);
  else if (r.intent === "done" || r.intent === "drop") toast(`<b>${r.cheer ? esc(r.cheer) : r.intent === "done" ? "Отметил сделанным" : "Удалил"}</b>${head}${r.titles.map((t) => `<div class="li">• ${esc(t.title)}${loggedText(lg.get(t.id)) ? ` · ${esc(loggedText(lg.get(t.id)))}` : ""}</div>`).join("")}${more}`, 5200);
  else toast(`${head}${esc(r.reply || "")}`, 4500);
  invalidate("tasks", "day", "stats", ...(r.now ? [] : ["now"]));
  if (S.tab === "now") render(); else load(S.tab);
}

// Задача на экране «Сейчас» — к ней относятся уточнения «по ходу»
const focusId = () => (S.tab === "now" && S.now?.mode !== "pending" && !S.now?.work ? S.now?.card?.t?.id ?? null : null);

function captureBusy(d) {
  S.capturing = Math.max(0, S.capturing + d);
  compose.classList.toggle("working", S.capturing > 0);
}

compose.addEventListener("submit", async (e) => {
  e.preventDefault();
  const text = input.value.trim();
  if (!text) return;
  // Поле очищается сразу — можно писать следующее, пока LLM разбирает
  input.value = ""; autosize(); input.blur();
  captureBusy(1);
  toast(`<b>Разбираю…</b><div class="li">${esc(text.slice(0, 120))}</div>`, 90000);
  try {
    const r = await api("capture", { body: { text, focus_task_id: focusId() } });
    showCapture(r);
  } catch (err) {
    if (!input.value) { input.value = text; autosize(); }
    fail(err);
  } finally { captureBusy(-1); }
});

// Запись голоса: тап — начать, тап — закончить
let rec = null, recChunks = [], recStart = 0, recTimer;
micBtn.addEventListener("click", async () => {
  if (rec) { rec.stop(); return; }
  if (!S.meta?.voice) return toast("<b>Голос не настроен</b>На сервере нет распознавания.");
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
    rec = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    recChunks = [];
    rec.ondataavailable = (ev) => ev.data.size && recChunks.push(ev.data);
    rec.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      clearInterval(recTimer);
      compose.classList.remove("rec");
      $(".rec-time")?.remove();
      input.hidden = false;
      micBtn.innerHTML = I.mic;
      const blob = new Blob(recChunks, { type: rec.mimeType || "audio/mp4" });
      rec = null;
      if (Date.now() - recStart < 700) return;
      toast("<b>Распознаю…</b>", 90000);
      captureBusy(1);
      const f = focusId();
      try {
        const r = await api(`voice${f ? `?task=${f}` : ""}`, { raw: blob, type: blob.type });
        showCapture(r, r.transcript);
      } catch (err) { fail(err); } finally { captureBusy(-1); }
    };
    rec.start();
    recStart = Date.now();
    compose.classList.add("rec");
    input.hidden = true;
    micBtn.innerHTML = I.stop;
    const tm = document.createElement("div");
    tm.className = "rec-time";
    micBtn.before(tm);
    const upd = () => { const s = Math.floor((Date.now() - recStart) / 1000); tm.textContent = `● ${Math.floor(s / 60)}:${String(s % 60).padStart(2, "0")}`; };
    upd();
    recTimer = setInterval(upd, 500);
  } catch (err) { fail(new Error("Нет доступа к микрофону")); }
});

// ---------- Действия ----------
const ACT = {
  refreshNow: async () => { S.busy = true; render(); S.nowSeq++; await load("now", true); S.busy = false; render(); },
  go: () => nowAction(`go:${S.now.card.t.id}`, goOptimistic()),
  pause: () => pauseNow(),
  aside: () => asideNow(),
  front: (el) => frontTask(+el.dataset.id),
  parPause: (el) => parPause(+el.dataset.id),
  parDone: (el) => parDone(+el.dataset.id),
  resume: (el) => resumeTask(+el.dataset.id),
  ownTask: () => ownSheet(),
  prioSheet: () => prioSheet(),
  prioPick: (el) => prioPick(+el.dataset.id),
  prioOwn: () => { const id = S.now?.card?.t?.id; closeSheet(); setTimeout(() => ownSheet(id || null), 0); },
  ownProj: (el) => { own.p = el.dataset.p || null; ownPick("ownProj", own.p || ""); },
  ownMin: (el) => { own.min = +el.dataset.m; ownPick("ownMin", own.min); },
  ownKeep: (el) => { own.keep = el.dataset.k === "1"; ownPick("ownKeep", el.dataset.k); },
  ownGo: () => ownGo(),
  notNow: reasonsSheet,
  alt: (el) => {
    const a = (S.now.card.alt || []).find(([id]) => String(id) === el.dataset.id);
    nowAction(`alt:${el.dataset.id}`, pendingNow({ t: a ? { id: a[0], ti: a[1], min: a[2] } : null, msg: "Открываю…" }));
  },
  fin: (el) => {
    const r = el.dataset.r;
    if (r === "stuck") return stuckSheet();
    nowAction(`fin:${S.now.card.t.id}:${r}`, pendingNow({ prev: finLabel(r), msg: "Подбираю следующее…" }));
  },
  unstick: (el) => unstick(el.dataset.m),
  stuckOwn: () => {
    openSheet(`<div class="sheet-top"><h3>Что мешает?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
      <textarea class="field" id="stuckText" rows="3" placeholder="«не знаю, какой текст писать», «нужен доступ от Вити», «страшно звонить»"></textarea><div style="height:10px"></div>
      <button class="btn primary" data-act="stuckOwnGo">Помочь сдвинуться</button>`);
    $("#stuckText")?.focus({ preventScroll: true });
  },
  stuckOwnGo: () => { const text = $("#stuckText")?.value.trim(); unstick("auto", text); },
  stuckPlain: () => { closeSheet(); nowAction(`fin:${S.now.card.t.id}:stuck`, pendingNow({ prev: finLabel("stuck"), msg: "Подбираю другое…" })); },
  closeSheet,
  reject: async (el) => {
    const id = S.now.card.t.id, reason = el.dataset.r, title = S.now.card.t.ti;
    if (reason === "other") {
      openSheet(`<div class="sheet-top"><h3>Почему не сейчас?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
        <textarea class="field" id="reasonText" rows="3" placeholder="Одной фразой"></textarea><div style="height:10px"></div>
        <button class="btn primary" data-act="rejectOther">Отправить</button>`);
      $("#reasonText")?.focus({ preventScroll: true });
      return;
    }
    closeSheet();
    const lbl = REASONS.find(([k]) => k === reason)?.[2];
    nowAction(`rej:${id}:${reason}`, pendingNow({ msg: lbl ? `${lbl} — подбираю другое…` : "Подбираю другое…" }));
    if (reason === "irrelevant") {
      openSheet(`<h3>«${esc(title)}» неактуальна?</h3><div class="actions">
        <button class="btn red-t" data-act="taskOp" data-id="${id}" data-op="drop">Удалить задачу</button>
        <button class="btn gray" data-act="closeSheet">Оставить</button></div>
        <div class="footnote">Поменять срок можно в «Задачах» — словами: «срок в пятницу».</div>`);
    }
    if (reason === "wait") toast("<b>Жду ответа</b>Через 2 дня спрошу, пришёл ли ответ.");
  },
  rejectOther: async () => {
    const text = $("#reasonText")?.value.trim();
    const id = S.now.card.t.id;
    closeSheet();
    await nowAction(`rej:${id}:other`, pendingNow({ msg: "Подбираю другое…" }));
    if (text) api("now/reason", { body: { text } }).catch(() => {});
  },
  snooze: (el) => {
    const id = S.now.card.t.id, lbl = SNOOZE.find(([k]) => k === el.dataset.r)?.[1];
    closeSheet();
    nowAction(`snz:${id}:${el.dataset.r}`, pendingNow({ msg: `Отложил на ${(lbl || "").toLowerCase()} — подбираю другое…` }));
  },
  filter: (el) => { S.filter = el.dataset.f; render(); },
  openTask: (el) => taskSheet(+el.dataset.id),
  openTemplate: (el) => templateSheet(+el.dataset.id),
  checkInst: async (el) => {
    el.classList.add("on"); el.disabled = true;
    try {
      const r = await api(`tasks/${el.dataset.id}`, { body: { op: "done" } }), task = r.task;
      if (!cheerToast(r, task.title)) toast(`<b>Сделано ✓</b>${esc(task.title)}`, 2200);
      invalidate("now", "day", "stats");
      await load("tasks");
      if (!$("#sheetWrap").hidden) templateSheet(task.parent_id);
    } catch (e) { el.classList.remove("on"); el.disabled = false; fail(e); }
  },
  checkTask: async (el, ev) => {
    ev.stopPropagation();
    el.classList.add("on");
    el.closest(".row")?.classList.add("gone");
    try {
      const r = await api(`tasks/${el.dataset.id}`, { body: { op: "done" } }), task = r.task;
      if (!cheerToast(r, task.title)) toast(`<b>Готово ✓</b>${esc(task.title)}`, 2200);
      invalidate("now", "day", "stats");
      setTimeout(() => load("tasks"), 600);
    } catch (e) { el.classList.remove("on"); el.closest(".row")?.classList.remove("gone"); fail(e); }
  },
  taskOp: (el) => taskOp(+el.dataset.id, el.dataset.op),
  editTask: async (el) => {
    const text = $("#editText")?.value.trim();
    if (!text) return;
    el.disabled = true; el.textContent = "Применяю…";
    try {
      const r = await api(`tasks/${el.dataset.id}/edit`, { body: { text } });
      closeSheet();
      toast(`<b>Поправил</b>${esc(r.reply)}`);
      invalidate("now", "day");
      await load("tasks");
    } catch (e) { el.disabled = false; el.textContent = "Применить"; fail(e); }
  },
  day: (el) => { S.day = +el.dataset.d; S.today = null; render(); load("day"); },
  planMode: (el) => {
    S.planMode = el.dataset.m;
    lsSet("planMode", S.planMode);
    render(); load("day");
  },
  weekNav: (el) => { S.weekOffset = Math.max(0, Math.min(4, S.weekOffset + +el.dataset.d)); S.week = null; render(); load("day"); view.scrollTo(0, 0); },
  openWeekTask: (el) => { if (!DRAG.suppressClick) taskSheet(+el.dataset.id); },
  replan: () => {
    openSheet(`<h3>Пересобрать неделю?</h3><p class="footnote" style="margin:0 4px 16px">Ручные перестановки с сегодняшнего дня сбросятся, задачи заново разложатся по свободному времени и срокам.</p>
      <div class="actions"><button class="btn primary" data-act="replanYes">Пересобрать</button><button class="btn gray" data-act="closeSheet">Отмена</button></div>`);
  },
  replanYes: async () => {
    closeSheet();
    try { const r = await api("plan/reset", { body: {} }); toast(`<b>Неделя пересобрана</b>Сброшено закреплений: ${r.reset}`, 2500); invalidate("now"); await load("day"); } catch (e) { fail(e); }
  },
  moveTask: async (el) => {
    closeSheet();
    try {
      await api("plan/move", { body: { id: +el.dataset.id, date: el.dataset.date } });
      toast(`<b>Перенёс</b>на ${esc(dueLabel(el.dataset.date + "T12:00:00"))}`, 2200);
      invalidate("now", "tasks", "day");
      await load(S.tab);
    } catch (e) { fail(e); }
  },
  // Регулярное дело сделано без таймера (пришло напоминание — уже выложил): отметка и следующая карточка
  doneNow: async () => {
    const t = S.now?.card?.t;
    if (!t || S.busy) return;
    const before = S.now, seq = ++S.nowSeq;
    S.now = pendingNow({ prev: "Готово", msg: "Подбираю следующее…" });
    render();
    try {
      const r = await api(`tasks/${t.id}`, { body: { op: "done" } });
      if (!cheerToast(r, t.ti)) toast(`<b>Сделано ✓</b>${esc(t.ti)}`, 2200);
      if (seq === S.nowSeq) await load("now", true);
    } catch (e) {
      if (seq === S.nowSeq) { S.now = before; render(); }
      fail(e);
    }
    invalidate("tasks", "day", "stats");
  },
  checkDaily: async (el) => {
    el.classList.add("on");
    try {
      const r = await api(`tasks/${el.dataset.id}`, { body: { op: "done" } }), task = r.task;
      if (!cheerToast(r, task.title)) toast(`<b>Сделано ✓</b>${esc(task.title)}`, 2200);
      invalidate("now", "tasks", "stats");
      await load("day");
    } catch (e) { el.classList.remove("on"); fail(e); }
  },
  rate: async (el) => {
    const key = el.dataset.key, rating = +el.dataset.r;
    try {
      await api("pairs", { body: { key, rating } });
      if (S.pairs) S.pairs = S.pairs.map((p) => (p.key === key ? { ...p, rating } : p));
      if (S.today) S.today.items = S.today.items.map((x) => (x.key === key ? { ...x, rating, eff: x.mark ?? rating } : x));
      if (S.scheds) S.scheds = S.scheds.map((sc) => ({ ...sc, subjects: sc.subjects.map((p) => (p.key === key ? { ...p, rating } : p)) }));
      invalidate("now");
      if (!$("#sheetWrap").hidden && $("#sheet .sed")) schedSheet();
      else if (!$("#sheetWrap").hidden && $("#sheet .blk")) blockSheet(S.blockK);
      render();
      if (S.tab === "day") load("day").then(() => { if (!$("#sheetWrap").hidden && $("#sheet .blk")) blockSheet(S.blockK); });
    } catch (e) { fail(e); }
  },
  openContext: () => {
    const c = S.context;
    if (MULTI && !c?.owner) return contextSheet(false);
    openSheet(`<div class="sheet-top"><h3>Контекст</h3><button class="link" data-act="closeSheet">Готово</button></div>
      <div class="group" style="padding:6px 16px 14px"><div class="md">${c?.text ? mdRender(c.text) : "<p>Пусто.</p>"}</div></div>
      <div class="footnote">${c?.curated_at ? `Актуализирован ${esc(dueLabel(c.curated_at))}. ` : ""}${c?.can_write ? "Синхронизирован с Google Doc." : "В Google Doc пока не пишется: не подключён Apps Script."}</div>`);
  },
  statsWeek: (el) => { S.statsWeek = Math.max(0, Math.min(104, S.statsWeek + +el.dataset.d)); S.statsDay = null; render(); load("stats"); },
  statsDay: (el) => { S.statsDay = el.dataset.key; render(); },
  goalSheet,
  setGoal: (el) => saveGoal(+el.dataset.min),
  setGoalOwn: () => {
    const min = +($("#goalH")?.value || 0) * 60 + +($("#goalM")?.value || 0), lim = S.stats?.goal_custom || { min: 10, max: 960 };
    if (min < lim.min || min > lim.max) return toast(`<b>Цель — от ${hmin(lim.min)} до ${hmin(lim.max)}</b>`, 2200);
    saveGoal(min);
  },
  sessionSheet: (el) => sessionSheet(+el.dataset.id, el.dataset.day),
  sessStep: (el) => sessStep(+el.dataset.d),
  sessRes: (el) => sessRes(el.dataset.r),
  sessSave: () => sessSave(sessEdit?.min ?? null),
  sessDrop: () => sessSave(null),
  pushOn,
  pushTest: async () => { try { const r = await api("push/test", { body: {} }); toast(r.sent ? "<b>Отправил</b>Должно прийти через пару секунд." : "<b>Не дошло</b>Попробуй выключить и включить снова."); } catch (e) { fail(e); } },
  pushOff: async () => {
    try {
      const sub = S.pushSub;
      if (sub) { await api("push/unsubscribe", { body: { endpoint: sub.endpoint } }); await sub.unsubscribe().catch(() => {}); }
      S.pushSub = null; render(); toast("<b>Уведомления выключены</b>", 2000);
    } catch (e) { fail(e); }
  },
  curate: async (el) => {
    el.querySelector(".grow").textContent = "Актуализирую… до пары минут";
    try {
      const { result } = await api("context/curate", { body: {} });
      toast(result ? `<b>${result.changed ? "Контекст обновлён" : "Без изменений"}</b>${esc(result.summary || "")}` : "<b>Не получилось</b>LLM недоступна");
      await load("more");
    } catch (e) { fail(e); }
  },
};

// Расписание: шторка расписания и шторка занятия в «План → День»
Object.assign(ACT, {
  openSched: (el) => {
    const x = (S.scheds || []).find((y) => y.id === el.dataset.id);
    S.sed = sedFrom(x); S.sedError = null; S.sedBusy = false; S.sedConfirm = false;
    if (!x) { const [st, en, wds] = ADD_DEFAULT.work; Object.assign(S.sed.add, { start: st, end: en, wds: [...wds] }); }
    schedSheet();
  },
  sedKind: (el) => {
    const e = S.sed, k = el.dataset.k;
    if (!e.name || e.name === SK[e.kind][1] || e.name === { uni: "Вуз", school: "Школа", work: "Работа", other: "Занятия" }[e.kind]) e.name = "";
    e.kind = k;
    if (!e.items.length) { const [st, en, wds] = ADD_DEFAULT[k]; Object.assign(e.add, { start: st, end: en, wds: [...wds], parity: null }); }
    schedSheet();
  },
  sedType: (el) => { S.sed.type = el.dataset.t; S.sedError = null; schedSheet(); },
  sedWd: (el) => { const a = S.sed.add, d = +el.dataset.d; a.wds = a.wds.includes(d) ? a.wds.filter((x) => x !== d) : [...a.wds, d]; schedSheet(); },
  sedParity: (el) => { S.sed.add.parity = el.dataset.p || null; schedSheet(); },
  sedWeek: (el) => { S.sed.this_week = el.dataset.w; schedSheet(); },
  sedAdd: () => {
    const e = S.sed, a = e.add;
    const title = (a.title || "").trim() || ({ uni: "Пара", school: "Урок", work: "Работа", other: "Занятие" }[e.kind]);
    if (!a.wds.length) { S.sedError = "Выберите дни недели"; return schedSheet(); }
    if (!/^\d\d:\d\d$/.test(a.start) || !/^\d\d:\d\d$/.test(a.end) || a.start === a.end) { S.sedError = "Укажите время начала и конца"; return schedSheet(); }
    for (const wd of a.wds) if (!e.items.some((x) => x.wd === wd && x.start === a.start && x.title === title)) e.items.push({ id: null, wd, start: a.start, end: a.end, title, parity: a.parity });
    if (a.parity && !e.this_week) e.this_week = "odd";
    S.sedError = null;
    a.title = ""; a.wds = [];
    schedSheet();
  },
  sedDelItem: (el) => { S.sed.items.splice(+el.dataset.i, 1); schedSheet(); },
  sedSave: async () => {
    const e = S.sed;
    S.sedBusy = true; S.sedError = null; schedSheet();
    const body = {
      id: e.id, kind: e.kind, name: (e.name || "").trim() || { uni: "Вуз", school: "Школа", work: "Работа", other: "Занятия" }[e.kind],
      commute_min: e.commute_min || 0, items: e.type === "manual" ? e.items.map(({ id, wd, start, end, title, parity }) => ({ id, wd, start, end, title, parity: parity || null })) : [],
      this_week: e.items.some((x) => x.parity) ? e.this_week || "odd" : null, from: e.from || null, to: e.to || null,
    };
    if (e.type === "ics") { if ((e.url || "").trim()) body.url = e.url.trim(); else if (!e.host) { S.sedBusy = false; S.sedError = "Вставьте ссылку на календарь"; return schedSheet(); } }
    else if (!e.legacy) body.url = null;
    try {
      const r = await api("schedules", { body });
      S.scheds = r.schedules; S.sedBusy = false;
      invalidate("now", "day", "more");
      if (r.error) {
        // Сохранено, но календарь не открылся — оставляем шторку с ошибкой
        S.sed = sedFrom(r.schedules.find((y) => y.id === r.id)); S.sed.error = r.error;
        schedSheet();
      } else {
        closeSheet();
        const n = r.events, work = e.kind === "work";
        toast(`<b>Расписание сохранено</b>${n ? `${n} ${work ? plural(n, "рабочий день", "рабочих дня", "рабочих дней") : plural(n, "занятие", "занятия", "занятий")} на 5 недель вперёд` : "В ближайшие недели ничего нет"}`, 2600);
      }
      render();
    } catch (err) { S.sedBusy = false; S.sedError = err.message; schedSheet(); }
  },
  sedDelete: async () => {
    if (!S.sedConfirm) { S.sedConfirm = true; return schedSheet(); }
    try {
      const r = await api("schedules/delete", { body: { id: S.sed.id } });
      S.scheds = r.schedules;
      closeSheet(); toast("<b>Расписание удалено</b>", 2000);
      invalidate("now", "day"); render();
    } catch (err) { fail(err); }
  },
  openBlock: (el) => blockSheet(el.dataset.k),
  markBlock: (el) => {
    const x = S.today?.items.find((y) => blockKey(y) === S.blockK);
    if (!x) return;
    sendMark({ source: x.source, title: x.key, rating: el.dataset.r === "" ? null : +el.dataset.r });
  },
  markHome: (el) => sendMark({ source: el.dataset.source, home: !!el.dataset.on }),
});

// «Я работаю»: кнопки экрана и шторки «Что успел?»
Object.assign(ACT, {
  workStart: () => workStart(),
  workFromOwn: () => { closeSheet(); setTimeout(workStart, 0); },
  workPause: () => workPause(),
  workFinish: () => workFinishSheet(),
  wkStep: (el) => wkStep(+el.dataset.d),
  wkProj: (el) => {
    const p = el.dataset.p;
    if (W.projects.has(p)) W.projects.delete(p); else W.projects.add(p);
    el.classList.toggle("on", W.projects.has(p));
    wkRefresh();
  },
  wkTask: (el) => {
    const id = +el.dataset.id, t = W.tasks?.find((x) => x.id === id);
    if (!t) return;
    if (W.sel.has(id)) W.sel.delete(id); else W.sel.set(id, true);
    el.outerHTML = wkTaskRow(t);
    wkRefresh(false);
  },
  wkState: (el) => {
    if (el.dataset.i !== undefined) {
      const a = W.added[+el.dataset.i];
      if (a) { a.done = !a.done; wkRefresh(); }
      return;
    }
    const id = +el.dataset.id, t = W.tasks?.find((x) => x.id === id);
    if (!t || !W.sel.has(id)) return;
    W.sel.set(id, !W.sel.get(id));
    el.closest(".wk-row").outerHTML = wkTaskRow(t);
  },
  wkAdd: () => wkAdd(),
  wkDel: (el) => { W.added.splice(+el.dataset.i, 1); wkRefresh(); },
  wkSave: () => wkSave(),
  wkDrop: () => wkDrop(),
});

// ---------- «Есть дело важнее» ----------
// Показанная задача подобрана неверно по срочности: человек сам выбирает, что важнее, — и сразу начинает.
// Показанная уходит на 2 часа (кулдаун «priority»), выбор пишется в журнал.
function prioRows() {
  const list = S.prio?.tasks;
  if (!list) return `<div class="skeleton"><div class="sk"></div><div class="sk"></div><div class="sk" style="width:70%"></div></div>`;
  const q = (S.prio.q || "").trim().toLowerCase();
  const xs = q ? list.filter((t) => t.title.toLowerCase().includes(q) || (t.project || "").toLowerCase().includes(q)) : list;
  if (!xs.length) return `<div class="group"><div class="row"><div class="grow" style="color:var(--label2)">${list.length ? "Ничего не нашлось" : "Других дел нет"}</div></div></div>`;
  return `<div class="group">${xs.map((t) => {
    const meta = [t.project ? esc(projName(t.project)) : null, `${t.min} мин`, t.due_at ? `<span style="color:${t.due_kind === "hard" ? "var(--red)" : "var(--orange)"}">до ${esc(dueLabel(t.due_at))}</span>` : null, t.paused ? "на паузе" : null, t.regular ? "регулярное" : null].filter(Boolean).join(" · ");
    return `<button class="row" data-act="prioPick" data-id="${t.id}"><span class="dot" style="background:${projColor(t.project)};width:8px;height:8px;border-radius:50%;flex:none"></span>
      <div class="grow"><div class="t">${esc(t.title)}</div><div class="s">${meta}</div></div>${I.play.replace("<svg", '<svg style="width:16px;height:16px;color:var(--blue)"')}</button>`;
  }).join("")}</div>`;
}
async function prioSheet() {
  const t = S.now?.card?.t;
  if (!t) return;
  S.prio = { for: t.id, q: "", tasks: S.prio?.for === t.id ? S.prio.tasks : null };
  openSheet(`<div class="sheet-top"><h3>Что сейчас важнее?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <div class="footnote" style="margin:0 4px 10px">«${esc(t.ti.length > 60 ? t.ti.slice(0, 59) + "…" : t.ti)}» уйдёт на 2 часа, а выбранное дело сразу начнётся.</div>
    <input class="field" id="prioQ" type="search" placeholder="Найти дело" autocomplete="off" enterkeyhint="search">
    <div style="height:8px"></div>
    <div id="prioList">${prioRows()}</div>
    <div style="height:10px"></div>
    <div class="group"><button class="row" data-act="prioOwn"><span class="e" style="color:var(--blue)">${I.plus}</span><div class="grow" style="color:var(--blue)">Другое дело — напишу сам</div></button></div>`);
  $("#prioQ")?.addEventListener("input", (e) => { if (S.prio) { S.prio.q = e.target.value; const l = $("#prioList"); if (l) l.innerHTML = prioRows(); } });
  try {
    const r = await api("now/options");
    if (S.prio?.for !== t.id) return;
    S.prio.tasks = r.tasks;
  } catch (e) { fail(e); }
  const l = $("#prioList");
  if (l) l.innerHTML = prioRows();
}
function prioPick(id) {
  const t = S.now?.card?.t, x = S.prio?.tasks?.find((y) => y.id === id);
  if (!t || !x) return;
  closeSheet();
  const s = nowSec(), parked = shelf().find((y) => y.id === id);
  const start = parked ? s - parked.worked : s;
  // Мгновенно: таймер выбранного дела уже идёт
  const opt = {
    mode: "focus", rec_id: S.now.rec_id, task_id: id, started_at: start, at: new Date().toISOString(),
    card: { v: 1, m: "focus", s: start, t: { id, ti: x.title, p: x.project, min: parked?.min ?? x.min } }, shelf: shelf().filter((y) => y.id !== id), par: par(),
  };
  S.prio = null;
  nowAction(`pri:${t.id}:${id}`, opt);
}

// ---------- Выходной ----------
// В выходной серии не сгорают (день не засчитывается, но и не обрывает их), уведомлений почти нет:
// по ежедневным делам одно «Пора» без повторов, без утренней сводки и напоминания о серии.
const keyAdd = (k, n) => { const [y, m, d] = k.split("-").map(Number); return new Date(Date.UTC(y, m - 1, d + n)).toISOString().slice(0, 10); };
const keyDate = (k) => { const [y, m, d] = k.split("-").map(Number); return new Date(y, m - 1, d, 12); };
/** Понедельник недели дня (неделя — пн–вс) */
const weekKey = (k) => { const [y, m, d] = k.split("-").map(Number); return keyAdd(k, -((new Date(Date.UTC(y, m - 1, d)).getUTCDay() + 6) % 7)); };
function offLabel(k, today) {
  if (k === today) return "Сегодня";
  if (k === keyAdd(today, 1)) return "Завтра";
  const x = fmt({ weekday: "long", day: "numeric", month: "long" }).format(keyDate(k));
  return x[0].toUpperCase() + x.slice(1);
}
/** Подпись в строке «Выходной»: сегодня / завтра / ближайшая дата */
function offVal() {
  const o = S.daysOff;
  if (!o?.list?.length) return "";
  const k = o.list[0], l = offLabel(k, o.today);
  return k === o.today || k === keyAdd(o.today, 1) ? l.toLowerCase() : fmt({ day: "numeric", month: "short" }).format(keyDate(k)).replace(".", "");
}
function offBody() {
  const o = S.daysOff;
  if (!o) return `<div class="skeleton"><div class="sk"></div><div class="sk" style="width:70%"></div></div>`;
  const on = new Set(o.list), t = o.today, max = o.week_max || null;
  // Лимит в неделю: считаются все выходные недели, и прошедшие; день в заполненной неделе взять нельзя
  const taken = [...new Set([...(o.taken || []), ...o.list])];
  const used = (ws) => taken.filter((k) => weekKey(k) === ws).length;
  const full = (k) => !!max && !on.has(k) && used(weekKey(k)) >= max;
  const dis = (k) => (full(k) ? ` disabled title="Лимит выходных на эту неделю"` : "");
  const mark = `<span class="val" style="color:var(--blue)">${I.check.replace("<svg", '<svg style="width:18px;height:18px"')}</span>`;
  const row = (k) => `<button class="row" data-act="offToggle" data-day="${k}" aria-pressed="${on.has(k)}"${dis(k)}><span class="e">🌴</span><div class="grow">${esc(offLabel(k, t))}</div>${on.has(k) ? mark : ""}</button>`;
  const days = Array.from({ length: 12 }, (_, i) => keyAdd(t, i + 2));
  const later = o.list.filter((k) => k > days[days.length - 1]);
  return `<div class="group">${row(t)}${row(keyAdd(t, 1))}</div>
    <div class="section-h">Другие дни</div>
    <div class="picks offdays">${days.map((k) => {
      const d = keyDate(k), wd = fmt({ weekday: "short" }).format(d).replace(".", "");
      return `<button class="pick ${on.has(k) ? "on" : ""}" data-act="offToggle" data-day="${k}" aria-pressed="${on.has(k)}"${dis(k)}>${esc(wd[0].toUpperCase() + wd.slice(1))}, ${d.getDate()}</button>`;
    }).join("")}</div>
    ${later.length ? `<div class="section-h">Позже</div><div class="group">${later.map(row).join("")}</div>` : ""}
    <div class="section-h">Не больше в неделю</div>
    <div class="segmented four off-limit">${[...(o.week_max_options || [1, 2, 3]), null].map((n) =>
      `<button class="${n === max ? "on" : ""}" data-act="offLimit" data-max="${n ?? ""}" aria-pressed="${n === max}">${n ? `${n} ${n === 1 ? "день" : "дня"}` : "Без лимита"}</button>`).join("")}</div>
    <div class="footnote">${max ? `На этой неделе взято ${used(weekKey(t))} из ${max}. Неделя — с понедельника по воскресенье. Уже взятые выходные лимит не отменяет.` : "Можно ограничить, сколько выходных брать в неделю (пн–вс), — чтобы они не съедали рабочие дни."}</div>
    <div class="footnote">Серии в выходной не сгорают: день не засчитывается, но и не обрывает их. Уведомлений почти нет — по ежедневным делам одно «Пора» без повторов, без утренней сводки и напоминания о серии. Дела на неделю в выходной не планируются.</div>`;
}
async function offSheet() {
  openSheet(`<div class="sheet-top"><h3>Выходной</h3><button class="link" data-act="closeSheet">Готово</button></div><div id="offBody">${offBody()}</div>`);
  try { S.daysOff = await api("daysoff"); } catch (e) { fail(e); }
  const b = $("#offBody");
  if (b) b.innerHTML = offBody();
}
/** Выходной поставлен или снят: «Сейчас», план и статистика перестраиваются */
function afterOff(day, on) {
  if (S.now && day === dayKey(new Date())) S.now = { ...S.now, off: on };
  if (S.week?.days) S.week.days.forEach((d) => { if (d.key === day) d.off = on; });
  if (S.today?.day_key === day) S.today.off = on;
  invalidate("day", "stats");
  render();
  if (S.tab === "day" || S.tab === "stats") load(S.tab);
  else load("stats");
}
async function setOff(day, on) {
  const r = await api("daysoff", { body: { day, on } });
  S.daysOff = { ...(S.daysOff || {}), ...r };
  afterOff(day, on);
}
function offNow() {
  return `<div class="empty offday"><div class="big">🌴</div><h2>Сегодня выходной</h2>
    <p>Отдыхай. Серии не сгорят, а по ежедневным делам будет одно напоминание — без повторов.</p>
    <button class="btn primary" data-act="offPeek">Всё-таки поработать</button><div style="height:10px"></div>
    <button class="btn tinted" data-act="offCancelToday">Отменить выходной</button></div>`;
}
Object.assign(ACT, {
  offSheet: () => offSheet(),
  offToggle: async (el) => {
    const o = S.daysOff, day = el.dataset.day;
    if (!o || S.offBusy) return;
    const on = !o.list.includes(day), before = o.list, beforeTaken = o.taken || [];
    o.list = on ? [...before, day].sort() : before.filter((k) => k !== day);
    o.taken = on ? [...beforeTaken, day].sort() : beforeTaken.filter((k) => k !== day);
    S.offBusy = true;
    const b = $("#offBody");
    if (b) b.innerHTML = offBody();
    try { await setOff(day, on); } catch (e) { o.list = before; o.taken = beforeTaken; fail(e); } finally { S.offBusy = false; }
    const b2 = $("#offBody");
    if (b2) b2.innerHTML = offBody();
  },
  weekOff: async (el) => {
    const day = el.dataset.day, d = S.week?.days.find((x) => x.key === day);
    if (!d || S.offBusy) return;
    S.offBusy = true;
    const on = !d.off;
    d.off = on;
    render();
    try { await setOff(day, on); } catch (e) { d.off = !on; render(); fail(e); } finally { S.offBusy = false; }
  },
  offLimit: async (el) => {
    const o = S.daysOff, max = el.dataset.max ? +el.dataset.max : null;
    if (!o || S.offBusy || (o.week_max || null) === max) return;
    const before = o.week_max;
    o.week_max = max;
    S.offBusy = true;
    const b = $("#offBody");
    if (b) b.innerHTML = offBody();
    try {
      S.daysOff = { ...o, ...(await api("daysoff/limit", { body: { max } })) };
      toast(max ? `<b>Не больше ${max} ${max === 1 ? "выходного" : "выходных"} в неделю</b>` : "<b>Выходные без лимита</b>", 1800);
    } catch (e) { o.week_max = before; fail(e); } finally { S.offBusy = false; }
    const b2 = $("#offBody");
    if (b2) b2.innerHTML = offBody();
  },
  offPeek: () => { lsSet("offPeek", dayKey(new Date())); render(); },
  aiRecheck: async () => {
    if (S.aiRecheck) return;
    S.aiRecheck = true;
    render();
    try {
      const r = await api("ai/recheck", { body: {} });
      if (S.now) S.now = { ...S.now, ai_wait: r.ai_wait, ai_backlog: r.ai_backlog };
      toast(r.back ? `<b>ИИ снова работает</b>${r.ai_backlog ? `Разбираю записанное без него: ${r.ai_backlog}` : "Лимит обновился раньше срока"}` : "<b>Лимит ещё не обновился</b>Проверю снова через 20 минут", 2600);
      if (r.back) load("now", true);
    } catch (e) { fail(e); } finally { S.aiRecheck = false; render(); }
  },
  offCancelToday: async () => {
    if (S.offBusy) return;
    S.offBusy = true;
    try { await setOff(dayKey(new Date()), false); } catch (e) { fail(e); } finally { S.offBusy = false; }
  },
});

document.addEventListener("click", (e) => {
  const tab = e.target.closest("[data-tab]");
  if (tab) {
    if (staleV) lsSet("tab", tab.dataset.tab); // после перезагрузки откроется вкладка, которую нажали
    if (safeReload()) return;
    return setTab(tab.dataset.tab);
  }
  const el = e.target.closest("[data-act]");
  if (!el || el.disabled) return;
  const fn = ACT[el.dataset.act];
  if (fn) fn(el, e);
});

// Возврат в приложение: экран сразу, свежие данные следом
document.addEventListener("visibilitychange", () => {
  if (document.visibilityState !== "visible") return;
  shownAt = Date.now();
  if (safeReload()) return; // вышла новая версия — сначала обновиться
  // Экран входа: вернулись из Telegram — сразу проверяем, подтверждён ли вход
  if (MULTI && inGate()) { if (S.gate?.step === "wait") pollLogin(0); return; }
  if (!S.started) return;
  invalidate("tasks", "day");
  if (S.tab === "now" && S.now && S.now.mode !== "focus" && Date.now() - Date.parse(S.now.at) > 5 * 60000) load("now", true);
  else { invalidate("now"); load(S.tab); }
});

// ================= Приложение для всех (/app/): вход через Telegram, первые шаги, аккаунт =================
// В старом входе по секретному пути (MULTI = false) ничего из этого не работает — там всё как раньше.
const TG_ICON = '<svg viewBox="0 0 24 24" fill="currentColor"><path d="M21.4 4.3 18.3 19c-.2 1-.8 1.3-1.7.8l-4.6-3.4-2.2 2.1c-.2.2-.5.5-1 .5l.3-4.7 8.6-7.8c.4-.3-.1-.5-.6-.2L6.5 13 2 11.6c-1-.3-1-1 .2-1.5L20 3.2c.8-.3 1.6.2 1.4 1.1Z"/></svg>';
const inGate = () => document.body.classList.contains("gate");
let loginTimer = null;

/** Экран входа: вместо приложения, без таб-бара и поля ввода */
function showGate(state = {}) {
  if (inGate() && !state.force) return;
  clearTimeout(loginTimer);
  closeSheet();
  S.gate = { step: "start", ...state };
  document.body.classList.add("gate");
  view.classList.add("gate-view");
  renderGate();
}
function hideGate() {
  clearTimeout(loginTimer);
  document.body.classList.remove("gate");
  view.classList.remove("gate-view");
}

function renderGate() {
  const g = S.gate;
  const icon = `<img class="gate-icon" src="icon-180.png" alt="" width="88" height="88">`;
  if (g.step === "wait") {
    view.innerHTML = `<div class="gate-box">${icon}
      <h1 class="gate-h">${g.seen ? "Нажмите «Войти» в боте" : "Подтвердите вход в Telegram"}</h1>
      <ol class="gate-steps">
        <li class="${g.seen ? "ok" : ""}">Откройте бота — кнопка ниже</li>
        <li class="${g.seen ? "ok" : ""}">Нажмите «Запустить»</li>
        <li>Нажмите «✅ Войти» — и возвращайтесь сюда</li>
      </ol>
      <a class="btn tg" href="${esc(g.link)}" target="_blank" rel="noopener">${TG_ICON}Открыть Telegram</a>
      <div class="gate-status"><span class="spin">${I.activity}</span>Ждём подтверждения…</div>
      <button class="link gate-cancel" data-act="loginCancel">Отмена</button></div>`;
    return;
  }
  view.innerHTML = `<div class="gate-box">${icon}
    <h1 class="gate-h big">Сейчас</h1>
    <p class="gate-lead">Одно дело, которое стоит сделать прямо сейчас. Остальное подождёт.</p>
    ${g.error ? `<p class="gate-err">${esc(g.error)}</p>` : ""}
    <button class="btn tg" data-act="login" ${g.busy ? "disabled" : ""}>${TG_ICON}Войти через Telegram</button>
    <p class="gate-fine">Нажимая «Войти», вы принимаете <a href="/terms" target="_blank">условия использования</a> и <a href="/privacy" target="_blank">политику конфиденциальности</a>. Регистрация — это первый вход.</p>
    <a class="gate-about" href="/">Что умеет приложение →</a></div>`;
}

async function startLogin() {
  S.gate = { step: "start", busy: true };
  renderGate();
  try {
    const r = await api("auth/start", { body: { consent: true } });
    S.gate = { step: "wait", code: r.code, poll: r.poll, link: r.link, until: Date.now() + r.ttl_s * 1000 };
    renderGate();
    // Тап был только что — пробуем сразу открыть Telegram; если браузер не дал, есть кнопка «Открыть Telegram»
    try { window.open(r.link, "_blank", "noopener"); } catch {}
    pollLogin(2000);
  } catch (e) {
    S.gate = { step: "start", error: e.message };
    renderGate();
  }
}

function pollLogin(delay = 1500) {
  clearTimeout(loginTimer);
  const g = S.gate;
  if (!g || g.step !== "wait") return;
  loginTimer = setTimeout(async () => {
    if (S.gate !== g) return;
    if (Date.now() > g.until) { S.gate = { step: "start", error: "Время на вход вышло — нажмите «Войти» ещё раз." }; return renderGate(); }
    try {
      const r = await api("auth/poll", { body: { code: g.code, poll: g.poll } });
      if (S.gate !== g) return;
      if (r.status === "ok") { lsClear(); location.replace(location.pathname); return; } // чистый старт уже с входом
      if (r.status === "rejected") { S.gate = { step: "start", error: "Вход отменён в Telegram." }; return renderGate(); }
      if (r.status === "expired") { S.gate = { step: "start", error: "Ссылка для входа устарела — нажмите «Войти» ещё раз." }; return renderGate(); }
      if (r.status === "seen" && !g.seen) { g.seen = true; renderGate(); }
    } catch {}
    pollLogin(document.visibilityState === "visible" ? 1500 : 5000);
  }, delay);
}

// ---------- Аккаунт в «Ещё» ----------
function accountSection() {
  const m = S.me || {};
  return `<div class="section-h">Аккаунт</div><div class="group">
    <div class="row"><div class="avatar">${esc((m.name || "?").trim().slice(0, 1).toUpperCase())}</div>
      <div class="grow"><div class="t">${esc(m.name || "Без имени")}</div><div class="s">${m.username ? `@${esc(m.username)} · ` : ""}вход через Telegram</div></div></div>
  </div>`;
}
function dangerSection() {
  return `<div class="section-h">Выход</div><div class="group">
    <button class="row" data-act="logout"><div class="grow" style="color:var(--blue)">Выйти</div></button>
    ${S.me?.owner ? "" : `<button class="row" data-act="deleteAccount"><div class="grow" style="color:var(--red)">Удалить аккаунт</div></button>`}
  </div>
  ${S.me?.owner ? "" : `<div class="footnote">Удаление стирает задачи, проекты, статистику, контекст и подключение ИИ. Отменить нельзя.</div>`}
  <div class="footnote legal-links"><a href="/privacy" target="_blank">Политика конфиденциальности</a> · <a href="/terms" target="_blank">Условия</a></div>`;
}

Object.assign(ACT, {
  login: () => startLogin(),
  loginCancel: () => { clearTimeout(loginTimer); S.gate = { step: "start" }; renderGate(); },
  logout: async () => {
    try { await api("auth/logout", { body: {} }); } catch {}
    lsClear();
    location.replace(location.pathname);
  },
  deleteAccount: () => openSheet(`<div class="sheet-top"><h3>Удалить аккаунт?</h3><button class="link" data-act="closeSheet">Отмена</button></div>
    <p class="sheet-p">Задачи, проекты, статистика, контекст и подключение ИИ будут удалены навсегда. Вернуть их будет нельзя.</p>
    <button class="btn red" data-act="deleteAccountYes">Удалить навсегда</button>`),
  deleteAccountYes: async (el) => {
    el.disabled = true;
    try { await api("account/delete", { body: { confirm: true } }); lsClear(); location.replace("/"); } catch (e) { el.disabled = false; fail(e); }
  },
});

/** Старт приложения для всех: перенос входа (?t=…), кто я, первые шаги, потом обычное приложение */
async function boot() {
  const t = new URLSearchParams(location.search).get("t");
  if (t) {
    history.replaceState(null, "", location.pathname + location.hash);
    try { await api("auth/redeem", { body: { token: t } }); } catch {}
  }
  // С кэшем — сразу приложение, «кто я» проверяется следом (401 покажет экран входа)
  let cached = null;
  try { cached = JSON.parse(ls("me", "null")); } catch {}
  if (cached && setupDone(cached) && !t) {
    S.me = cached;
    startApp();
    api("me").then((m) => { S.me = m; lsSet("me", JSON.stringify(m)); if (S.tab === "more") render(); }).catch(() => {});
    return;
  }
  try {
    S.me = await api("me");
  } catch (e) {
    if (!inGate()) { view.innerHTML = `<div class="empty"><div class="big" style="background:var(--fill)">📡</div><h2>Нет связи</h2><p>${esc(e.message)}</p><button class="btn primary" onclick="location.reload()">Повторить</button></div>`; }
    return;
  }
  lsSet("me", JSON.stringify(S.me));
  await runSetup();
  startApp();
}

/** Контекст пользователя: просмотр и правка (у владельца — Google Doc, у остальных — здесь) */
function contextSheet(edit) {
  const c = S.context || {};
  if (edit) {
    openSheet(`<div class="sheet-top"><h3>Контекст</h3><button class="link" data-act="ctxSave">Сохранить</button></div>
      <textarea id="ctxText" class="field ctx-edit" rows="16" placeholder="# Контекст&#10;&#10;## Общее&#10;- чем занимаюсь, цели&#10;&#10;## КОД — Проект&#10;- кто, что, договорённости">${esc(c.text || "")}</textarea>
      <div class="footnote">Markdown: «## КОД — Название» — раздел проекта, строки «- » — факты. ИИ учитывает это, когда подбирает дела.</div>`);
    return;
  }
  openSheet(`<div class="sheet-top"><h3>Контекст</h3><button class="link" data-act="closeSheet">Готово</button></div>
    <div class="group" style="padding:6px 16px 14px"><div class="md">${c.text ? mdRender(c.text) : "<p>Пока пусто. Расскажите о себе в «Настройка» → «Рассказать о себе» или напишите сами.</p>"}</div></div>
    <button class="btn tinted" data-act="ctxEdit">Править</button>
    <div class="footnote">${c.curated_at ? `ИИ обновлял ${esc(dueLabel(c.curated_at))}. ` : ""}Это видит только приложение — для подбора дел.</div>`);
}
Object.assign(ACT, {
  ctxEdit: () => contextSheet(true),
  ctxSave: async () => {
    try {
      const r = await api("context", { body: { text: $("#ctxText").value } });
      S.context = { ...S.context, ...r };
      closeSheet(); render();
      toast("<b>Контекст сохранён</b>", 1800);
    } catch (e) { fail(e); }
  },
});

/** «Ещё» → настройка: установка, обучение, ИИ, знакомство */
function moreSetupSection() {
  const row = (act, e, t, s) => `<button class="row" data-act="${act}"><span class="e">${e}</span><div class="grow"><div class="t">${t}</div>${s ? `<div class="s">${s}</div>` : ""}</div>${I.chev}</button>`;
  return `<div class="section-h">Настройка</div><div class="group">
    ${aiRow(row)}
    ${introRows(row)}
    ${isStandalone() ? "" : row("openInstall", "📲", "На экран «Домой»", "Откроется как приложение, с напоминаниями")}
    ${row("openTour", "📖", "Как пользоваться", "Главные экраны и жесты")}
  </div>`;
}

// ---------- Первые шаги: обучение, установка, ИИ, знакомство ----------
// Каждый шаг — полноэкранный экран (как экран входа); «Пропустить» есть всегда. Из «Ещё» шаги открываются заново.
let setupDone_ = null; // resolve текущего шага
function setupScreen(html) {
  document.body.classList.add("gate");
  view.classList.add("gate-view");
  view.scrollTop = 0;
  view.innerHTML = html;
}
function setupWait(render) {
  return new Promise((resolve) => { setupDone_ = resolve; render(); });
}
function setupFinish(step, state) {
  if (S.me) {
    S.me.onboarding = { ...(S.me.onboarding || {}), [step]: state };
    lsSet("me", JSON.stringify(S.me));
  }
  api("onboarding", { body: { step, state } }).catch(() => {});
  const r = setupDone_;
  setupDone_ = null;
  r?.();
}
/** Шаг, открытый из «Ещё»: после него — обратно в приложение */
async function setupFromMore(stepFn) {
  closeSheet();
  await stepFn();
  hideGate();
  render();
}

// ---------- Обучение ----------
const TOUR = [
  {
    art: `<div class="tm card"><div class="chips"><span class="chip"><span class="dot" style="background:var(--blue)"></span>Работа</span><span class="chip red">⚑ завтра</span></div>
      <div class="tm-title">Подготовить КП для клиента</div><div class="tm-why">Срок завтра, а сейчас как раз есть 45 минут</div>
      <div class="btn primary sm">${I.play}Начать</div><div class="tm-row"><div class="btn green-t sm">Уже сделал</div><div class="btn tinted sm">Не сейчас</div></div></div>`,
    h: "Одно дело — прямо сейчас",
    p: "На главном экране — одно дело, с которого стоит начать: приложение смотрит на сроки, важность и свободное время. «Не сейчас» — скажите почему, и оно подберёт другое. Есть дело важнее — выберите его, и таймер сразу пойдёт.",
  },
  {
    art: `<div class="tm card center"><div class="tm-ring"><svg viewBox="0 0 120 120"><circle cx="60" cy="60" r="50" class="trk"/><circle cx="60" cy="60" r="50" class="val"/></svg><b>18:42</b></div>
      <div class="tm-pills"><span>${I.pause}Пауза</span><span>${I.plus}Параллельно</span></div></div>`,
    h: "Таймер с паузой",
    p: "«Начать» запускает таймер. Отвлеклись — «Пауза», время продолжится с того же места. Два дела сразу — «Параллельно». В конце: «Готово», «Частично», «Застрял» или «Прервал».",
  },
  {
    art: `<div class="tm"><div class="tm-bubble">завтра до 12 отправить КП, купить корм и позвонить в банк</div>
      <div class="tm-compose"><span>Новая задача или уточнение…</span><i>${I.mic}</i></div></div>`,
    h: "Пишите или говорите",
    p: "Поле внизу — для всего: новые дела, уточнения («КП сдвинули на пятницу»), «сделал». Зажмите микрофон и надиктуйте — несколько дел одним сообщением тоже можно.",
  },
  {
    art: `<div class="tm card"><div class="tm-week"><div><b>Пн</b><i style="--c:var(--blue)"></i><i style="--c:var(--green)"></i></div><div class="on"><b>Вт</b><i style="--c:var(--indigo)"></i><i class="drag" style="--c:var(--orange)"></i></div><div><b>Ср</b><i style="--c:var(--blue)"></i></div><div><b>Чт</b><i style="--c:var(--green)"></i><i style="--c:var(--blue)"></i></div></div></div>`,
    h: "Задачи и план недели",
    p: "«Задачи» — всё по проектам, отметка одним тапом. «План» — неделя, разложенная по свободному времени: зажмите карточку и перетащите на другой день. Пары, уроки, работу и дорогу добавьте в «Ещё» → «Расписание» — в это время дел не будет.",
  },
  {
    art: `<div class="tm card tm-ctx"><div class="tm-h">Контекст</div><div class="tm-sec">## STD — Студия йоги</div>
      <div class="tm-li">— заказчик Оля, макеты к пятнице</div><div class="tm-li">— созвоны только после 12</div><div class="tm-sec">## Общее</div><div class="tm-li">— учусь в магистратуре</div></div>`,
    h: "Что приложение знает о вас",
    p: "Контекст — короткие заметки о вас и ваших проектах: люди, договорённости, ограничения. Собирается при знакомстве, дополняется ИИ, а поправить можно в «Ещё» → «Контекст». Его видит только приложение.",
  },
  {
    art: `<div class="tm card"><div class="tm-streak">🔥 <b>5</b><span>дней подряд</span></div>
      <div class="tm-steps"><div class="on">1 · Собрать референсы</div><div>2 · Набросать структуру</div><div>3 · Сверстать главную</div></div></div>`,
    h: "Серии и «Застрял»",
    p: "Цель по фокусу на день и серии дней подряд — во вкладке «Статистика». Не знаете, как подступиться, — нажмите «Застрял»: разобью задачу на шаги или придумаю дело на 10 минут.",
  },
  {
    art: `<div class="tm card center"><div class="tm-off">🌴</div><div class="tm-title">Сегодня выходной</div>
      <div class="tm-week tm-offweek"><div><b>Пт</b><span>🔥</span></div><div class="on"><b>Сб</b><span>🌴</span></div><div class="on"><b>Вс</b><span>🌴</span></div><div><b>Пн</b><span>🔥</span></div></div></div>`,
    h: "Выходной без потери серии",
    p: "Отдыхаете — сделайте день выходным: 🌴 у дня в «Плане» или «Ещё» → «Выходной». Серии не сгорят, а уведомлений почти не будет: по ежедневным делам — одно напоминание, без утренней сводки.",
  },
];

function stepTour() {
  return setupWait(() => {
    setupScreen(`<div class="tour">
      <button class="link tour-skip" data-act="tourSkip">Пропустить</button>
      <div class="tour-track" id="tourTrack">${TOUR.map((s, i) => `<section class="tour-card" data-i="${i}"><div class="tour-art">${s.art}</div><h2>${s.h}</h2><p>${s.p}</p></section>`).join("")}</div>
      <div class="tour-dots" id="tourDots">${TOUR.map((_, i) => `<i class="${i ? "" : "on"}"></i>`).join("")}</div>
      <button class="btn primary tour-next" data-act="tourNext">Далее</button></div>`);
    const track = $("#tourTrack");
    track.addEventListener("scroll", () => {
      const i = Math.round(track.scrollLeft / track.clientWidth);
      document.querySelectorAll("#tourDots i").forEach((d, k) => d.classList.toggle("on", k === i));
      $(".tour-next").textContent = i === TOUR.length - 1 ? "Начать" : "Далее";
    }, { passive: true });
  });
}

// ---------- Установка на экран «Домой» ----------
const isStandalone = () => matchMedia("(display-mode: standalone)").matches || navigator.standalone === true;
const isAndroid = () => /Android/.test(navigator.userAgent);
// Системный запрос установки (Android, Chrome): событие приходит заранее — сохраняем
if (MULTI) window.addEventListener("beforeinstallprompt", (e) => { e.preventDefault(); S.bip = e; if (S.installShown) renderInstall(); });

const SHARE_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round" stroke-linejoin="round"><path d="M12 15V3.5M7.5 8 12 3.5 16.5 8"/><path d="M8 11H6.5A1.5 1.5 0 0 0 5 12.5v7A1.5 1.5 0 0 0 6.5 21h11a1.5 1.5 0 0 0 1.5-1.5v-7a1.5 1.5 0 0 0-1.5-1.5H16"/></svg>';
const ADD_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="1.8" stroke-linecap="round"><rect x="4" y="4" width="16" height="16" rx="4"/><path d="M12 8.5v7M8.5 12h7"/></svg>';

/** Перед инструкцией для iPhone: одноразовый токен входа в адрес страницы и в манифест — приложение с экрана «Домой» откроется уже с входом */
async function prepareIosInstall() {
  try {
    const { token } = await api("install-token", { body: {} });
    history.replaceState(null, "", `${location.pathname}?t=${token}`);
    const link = document.querySelector('link[rel="manifest"]');
    if (link) link.href = `manifest.webmanifest?t=${token}`;
  } catch {}
}
function clearInstallToken() {
  if (location.search) history.replaceState(null, "", location.pathname + location.hash);
  const link = document.querySelector('link[rel="manifest"]');
  if (link) link.href = "manifest.webmanifest";
}

function renderInstall() {
  const icon = `<img class="gate-icon sm" src="icon-180.png" alt="" width="64" height="64">`;
  let body;
  if (isIOS && !isAndroid()) {
    body = `<h1 class="gate-h">Добавьте «Сейчас» на экран «Домой»</h1>
      <p class="gate-lead sm">Так оно откроется на весь экран, как обычное приложение, и сможет присылать напоминания.</p>
      <ol class="inst">
        <li><div class="inst-t">Нажмите «Поделиться» внизу Safari</div>
          <div class="inst-pic safari"><span>‹</span><span>›</span><span class="hl">${SHARE_ICON}</span><span>▢</span><span>⧉</span></div></li>
        <li><div class="inst-t">Пролистайте и выберите «На экран „Домой“»</div>
          <div class="inst-pic menu"><div>Скопировать</div><div>Добавить в избранное</div><div class="hl">На экран «Домой»<i>${ADD_ICON}</i></div></div></li>
        <li><div class="inst-t">Нажмите «Добавить» — и откройте «Сейчас» с экрана «Домой»</div>
          <div class="inst-pic home"><img src="icon-180.png" alt=""><span>Сейчас</span></div></li>
      </ol>
      <p class="gate-fine left">Открыли ссылку в Telegram? Сначала нажмите значок компаса или «Открыть в Safari» — добавить на экран «Домой» можно только из Safari.</p>
      <button class="btn primary" data-act="installDone">Готово, добавил</button>`;
  } else if (S.bip) {
    body = `<h1 class="gate-h">Установите «Сейчас»</h1>
      <p class="gate-lead sm">Приложение появится среди остальных, откроется на весь экран и сможет присылать напоминания.</p>
      <button class="btn primary" data-act="installPrompt">Установить</button>`;
  } else {
    body = `<h1 class="gate-h">Добавьте «Сейчас» на главный экран</h1>
      <p class="gate-lead sm">${isAndroid() ? "Откройте меню браузера ⋮ и выберите «Установить приложение» или «Добавить на главный экран»." : "На телефоне откройте сайт в Safari (iPhone) или Chrome (Android) и добавьте на главный экран. В Chrome на компьютере — значок установки в адресной строке."}</p>
      <button class="btn primary" data-act="installDone">Понятно</button>`;
  }
  setupScreen(`<div class="gate-box inst-box">${icon}${body}<button class="link gate-cancel" data-act="installSkip">Позже</button></div>`);
}

function stepInstall() {
  if (isStandalone()) { // уже открыто с экрана «Домой»
    S.me && (S.me.onboarding = { ...(S.me.onboarding || {}), install: "done" });
    api("onboarding", { body: { step: "install", state: "done" } }).catch(() => {});
    return Promise.resolve();
  }
  return setupWait(async () => {
    S.installShown = true;
    if (isIOS && !isAndroid()) await prepareIosInstall();
    renderInstall();
  });
}

Object.assign(ACT, {
  tourNext: () => {
    const track = $("#tourTrack");
    const i = Math.round(track.scrollLeft / track.clientWidth);
    if (i >= TOUR.length - 1) return setupFinish("tour", "done");
    track.scrollTo({ left: (i + 1) * track.clientWidth, behavior: "smooth" });
  },
  tourSkip: () => setupFinish("tour", "skipped"),
  installPrompt: async () => {
    const e = S.bip;
    if (!e) return;
    S.bip = null;
    e.prompt();
    const r = await e.userChoice.catch(() => null);
    setupFinish("install", r?.outcome === "accepted" ? "done" : "skipped");
  },
  installDone: () => { S.installShown = false; setupFinish("install", "done"); },
  installSkip: () => { S.installShown = false; clearInstallToken(); setupFinish("install", "skipped"); },
  openTour: () => setupFromMore(stepTour),
  openInstall: () => setupFromMore(() => setupWait(async () => { S.installShown = true; if (isIOS && !isAndroid()) await prepareIosInstall(); renderInstall(); })),
});

// ---------- Свой ИИ: Codex через ChatGPT или API-ключ ----------
let aiTimer = null;
const COPY_ICON = '<svg viewBox="0 0 24 24" fill="none" stroke="currentColor" stroke-width="2" stroke-linecap="round"><rect x="8" y="8" width="12" height="12" rx="3"/><path d="M16 8V6a2 2 0 0 0-2-2H6a2 2 0 0 0-2 2v8a2 2 0 0 0 2 2h2"/></svg>';

function aiRow(row) {
  const k = S.ai?.kind ?? S.me?.ai_kind;
  const lost = (S.ai?.status ?? S.me?.ai_status) === "expired";
  const s = S.me?.owner ? "Codex на сервере"
    : lost ? `<span style="color:var(--red)">${k === "apikey" ? "Ключ не работает — введите новый" : "Вход сброшен — войдите снова"}</span>`
    : k === "chatgpt" ? "Подключён аккаунт ChatGPT" : k === "apikey" ? "Подключён API-ключ" : "Не подключён — работает без ИИ";
  return row("openAi", lost ? "⚠️" : "✨", "ИИ", s);
}

/** Баннер на «Сейчас»: свой ИИ отвалился */
function aiLostBanner() {
  const key = S.me?.ai_kind === "apikey";
  return `<button class="ai-lost" data-act="openAi"><span class="ic">${I.warn}</span><span class="grow"><b>${key ? "OpenAI не принимает ваш ключ" : "Вход в ChatGPT сброшен"}</b>
    ИИ временно не работает — ${key ? "введите новый ключ" : "войдите снова"}, это минута.</span>${I.chev}</button>`;
}

let meAt = 0;
/** Обновить «кто я» (статус ИИ и т. п.) — не чаще раза в минуту; изменилось — перерисовать */
function refreshMe(force = false) {
  if (!MULTI || (!force && Date.now() - meAt < 60_000)) return;
  meAt = Date.now();
  api("me").then((m) => {
    const was = S.me?.ai_status;
    S.me = m;
    lsSet("me", JSON.stringify(m));
    if (was !== m.ai_status && !inGate()) render();
  }).catch(() => {});
}

function renderAi(mode = S.aiMode || "choose") {
  S.aiMode = mode;
  clearTimeout(aiTimer);
  const ai = S.ai || {};
  const icon = `<div class="ai-badge">✨</div>`;
  const close = `<button class="link gate-cancel" data-act="aiClose">${ai.kind ? "Готово" : "Пропустить"}</button>`;
  if (ai.owner) {
    return setupScreen(`<div class="gate-box">${icon}<h1 class="gate-h">ИИ уже работает</h1>
      <p class="gate-lead sm">У вас — Codex на сервере, ваш собственный вход. Подключать ничего не нужно.</p>${close}</div>`);
  }
  if (ai.status === "expired" && mode !== "apikey" && mode !== "chatgpt") {
    const key = ai.kind === "apikey";
    return setupScreen(`<div class="gate-box">${icon}<h1 class="gate-h">${key ? "OpenAI не принимает ваш ключ" : "Вход в ChatGPT сброшен"}</h1>
      <p class="gate-lead sm">${key ? "Похоже, ключ отозван или закончились деньги на счёте OpenAI. Введите новый ключ — и ИИ снова заработает." : "Так бывает, если вы вышли из всех устройств, сменили пароль или OpenAI завершил сессию. Войдите снова — займёт минуту."} Пока задачи разбираются без ИИ.</p>
      <button class="btn primary" data-act="aiMode" data-m="${key ? "apikey" : "chatgpt"}">${key ? "Ввести новый ключ" : "Войти снова"}</button>
      ${key ? `<button class="link gate-cancel" data-act="aiMode" data-m="chatgpt">Войти через ChatGPT</button>` : `<button class="link gate-cancel" data-act="aiMode" data-m="apikey">Подключить API-ключ</button>`}
      <button class="link gate-cancel" data-act="aiClose">Позже</button>
      <button class="link gate-cancel red" data-act="aiDisconnect">Отключить ИИ</button></div>`);
  }
  if (ai.kind && mode !== "apikey" && mode !== "chatgpt") {
    return setupScreen(`<div class="gate-box">${icon}<h1 class="gate-h">ИИ подключён</h1>
      <p class="gate-lead sm">${ai.kind === "chatgpt" ? "Через ваш аккаунт ChatGPT (Codex)." : "Через ваш API-ключ OpenAI."} Задачи разбираются точнее, «Сейчас» объясняет выбор.</p>
      <button class="btn primary" data-act="aiClose">Готово</button>
      <button class="link gate-cancel red" data-act="aiDisconnect">Отключить ИИ</button></div>`);
  }
  if (mode === "chatgpt") {
    const l = ai.login || {};
    if (l.state === "done" || (ai.kind === "chatgpt" && ai.status === "ok")) return renderAi("done");
    const waiting = l.state === "waiting";
    const warn = `<p class="gate-fine left ai-warn">⚠️ OpenAI ограничивает использование подписки ChatGPT сторонними сервисами — есть риск, что OpenAI ограничит ваш аккаунт. Надёжнее — <button class="inline-link" data-act="aiMode" data-m="apikey">API-ключ</button>.</p>`;
    const back = `<button class="link gate-cancel" data-act="aiMode" data-m="choose">Назад</button>`;
    const err = l.state === "failed" && l.error ? `<p class="gate-err">${esc(l.error)}</p>` : S.aiError ? `<p class="gate-err">${esc(S.aiError)}</p>` : "";
    // Запасной способ: код устройства (нужно включить в настройках ChatGPT)
    if (l.mode === "device" && (waiting || l.state === "failed")) {
      if (waiting) aiTimer = setTimeout(pollAi, 2000);
      return setupScreen(`<div class="gate-box ai-box">${icon}<h1 class="gate-h">Вход по коду</h1>
        <ol class="gate-steps ai-steps">
          <li><span>В ChatGPT должен быть включён вход по коду: «Настройки» → «Безопасность» → «Вход по коду устройства». <a href="https://chatgpt.com/#settings/Security" target="_blank" rel="noopener">Открыть настройки</a></span></li>
          <li><span>${waiting ? "Откройте страницу входа и введите код:" : "Получите код и введите его на странице входа OpenAI."}</span></li>
        </ol>
        ${waiting ? `<button class="ai-code" data-act="aiCopy" data-code="${esc(l.code)}"><b>${esc(l.code)}</b>${COPY_ICON}</button>
          <a class="btn primary" href="${esc(l.url)}" target="_blank" rel="noopener">Открыть страницу входа</a>
          <div class="gate-status"><span class="spin">${I.activity}</span>Ждём входа · код действует 15 минут</div>`
        : `${err}<button class="btn primary" data-act="aiGetCode" data-m="device" ${S.aiBusy ? "disabled" : ""}>${S.aiBusy ? "Получаю код…" : "Получить код"}</button>`}
        <button class="link gate-cancel" data-act="aiGetCode" data-m="link">Войти по ссылке</button>
        ${back}</div>`);
    }
    // Основной способ: ссылка, как у Codex на компьютере
    return setupScreen(`<div class="gate-box ai-box">${icon}<h1 class="gate-h">Вход через ChatGPT</h1>
      <ol class="gate-steps ai-steps">
        <li><span>${waiting ? "Нажмите «Войти в ChatGPT» и войдите в свой аккаунт." : "Получите ссылку и войдите по ней в свой аккаунт ChatGPT."}</span></li>
        <li><span>После входа браузер откроет страницу, которая не загрузится, — так и должно быть. Скопируйте её адрес из строки браузера: он начинается с <b>http://127.0.0.1:1455</b>.</span></li>
        <li><span>Вставьте адрес сюда — и готово.</span></li>
      </ol>
      ${waiting ? `<a class="btn primary" href="${esc(l.url)}" target="_blank" rel="noopener">Войти в ChatGPT</a>
        <div style="height:12px"></div>
        <textarea class="field ai-cb" id="aiCb" rows="3" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="http://127.0.0.1:1455/auth/callback?code=…"></textarea>
        ${err}
        <div class="btn-row2"><button class="btn tinted" data-act="aiPasteCb" ${S.aiBusy ? "disabled" : ""}>Вставить</button>
          <button class="btn primary" data-act="aiFinish" ${S.aiBusy ? "disabled" : ""}>${S.aiBusy ? "Сохраняю вход…" : "Завершить вход"}</button></div>
        <div class="gate-status">Ссылка действует 10 минут</div>`
      : `${err}<button class="btn primary" data-act="aiGetCode" data-m="link" ${S.aiBusy ? "disabled" : ""}>${S.aiBusy ? "Получаю ссылку…" : "Получить ссылку"}</button>`}
      <button class="link gate-cancel" data-act="aiGetCode" data-m="device">Войти по коду устройства</button>
      ${warn}
      ${back}</div>`);
  }
  if (mode === "apikey") {
    return setupScreen(`<div class="gate-box ai-box">${icon}<h1 class="gate-h">API-ключ OpenAI</h1>
      <p class="gate-lead sm">Создайте ключ на <a href="https://platform.openai.com/api-keys" target="_blank" rel="noopener">platform.openai.com</a> и вставьте сюда. Оплата — по вашему тарифу OpenAI, разбор задачи стоит доли цента.</p>
      <input class="field ai-key" id="aiKey" type="password" autocomplete="off" autocapitalize="off" spellcheck="false" placeholder="sk-…">
      ${S.aiError ? `<p class="gate-err">${esc(S.aiError)}</p>` : ""}
      <button class="btn primary" data-act="aiSaveKey" ${S.aiBusy ? "disabled" : ""}>${S.aiBusy ? "Проверяю…" : "Проверить и сохранить"}</button>
      <p class="gate-fine left">Ключ хранится зашифрованным и используется только для ваших задач. Отключить можно в любой момент.</p>
      <button class="link gate-cancel" data-act="aiMode" data-m="choose">Назад</button></div>`);
  }
  if (mode === "done") {
    return setupScreen(`<div class="gate-box">${icon}<h1 class="gate-h">Готово, ИИ подключён</h1>
      <p class="gate-lead sm">Теперь задачи разбираются точнее: сроки, оценки и проекты проставляются сами.</p>
      <button class="btn primary" data-act="aiClose">Дальше</button></div>`);
  }
  // Выбор способа
  setupScreen(`<div class="gate-box ai-box">${icon}<h1 class="gate-h">Подключите ИИ</h1>
    <p class="gate-lead sm">По желанию. С ИИ задачи разбираются точнее, а «Сейчас» объясняет выбор. Без него приложение тоже работает.</p>
    ${ai.available === false ? `<p class="gate-err">Подключение ИИ на сервере ещё не настроено. Можно продолжить без него.</p>` : `
    <button class="ai-opt" data-act="aiMode" data-m="chatgpt"><b>Аккаунт ChatGPT</b><span>Через Codex и вашу подписку Plus или Pro. Есть риск ограничений со стороны OpenAI.</span>${I.chev}</button>
    <button class="ai-opt" data-act="aiMode" data-m="apikey"><b>API-ключ OpenAI</b><span>Надёжнее: оплата по факту в вашем аккаунте OpenAI.</span>${I.chev}</button>`}
    ${close}</div>`);
}

async function pollAi() {
  if (S.aiMode !== "chatgpt") return;
  try { S.ai = await api("ai"); } catch {}
  if (S.aiMode === "chatgpt") renderAi("chatgpt");
}

function stepAi() {
  return setupWait(async () => {
    try { S.ai = await api("ai"); } catch { S.ai = { available: false }; }
    if (S.ai.owner) return setupFinish("ai", "done");
    S.aiError = null;
    renderAi(S.ai.kind ? "connected" : "choose");
  });
}

Object.assign(ACT, {
  openAi: () => setupFromMore(stepAi),
  aiMode: (el) => { S.aiError = null; renderAi(el.dataset.m); },
  aiGetCode: async (el) => {
    const m = el?.dataset.m === "device" ? "device" : "link";
    if (S.aiBusy) return;
    S.aiBusy = true; S.aiError = null; S.ai = { ...S.ai, login: { state: null, mode: m } }; renderAi("chatgpt");
    try { const r = await api("ai/chatgpt/start", { body: { mode: m } }); S.ai = { ...S.ai, login: r.login }; } catch (e) { S.ai = { ...S.ai, login: { state: "failed", mode: m, error: e.message } }; }
    S.aiBusy = false; renderAi("chatgpt");
  },
  aiPasteCb: async () => {
    try { const t = await navigator.clipboard.readText(); const f = $("#aiCb"); if (f && t) f.value = t.trim(); }
    catch { toast("<b>Не получилось вставить</b>Нажмите на поле и выберите «Вставить»", 2600); }
  },
  aiFinish: async () => {
    const url = $("#aiCb")?.value.trim();
    if (!url) { $("#aiCb")?.focus(); return; }
    if (S.aiBusy) return;
    S.aiBusy = true; S.aiError = null; renderAi("chatgpt");
    const keep = url;
    try {
      const r = await api("ai/chatgpt/complete", { body: { url } });
      S.ai = { ...S.ai, login: r.login };
      if (r.login?.state === "done") S.ai = await api("ai");
      else if (r.login?.state === "waiting") S.aiError = r.login.error || null;
    } catch (e) { S.aiError = e.message; }
    S.aiBusy = false; renderAi("chatgpt");
    const f = $("#aiCb");
    if (f && S.ai?.login?.state === "waiting") f.value = keep;
  },
  aiCopy: async (el) => {
    try { await navigator.clipboard.writeText(el.dataset.code); toast("<b>Код скопирован</b>Вставьте его на странице входа OpenAI", 2500); } catch {}
  },
  aiSaveKey: async () => {
    const key = $("#aiKey")?.value.trim();
    if (!key) return;
    S.aiBusy = true; S.aiError = null; renderAi("apikey");
    try { await api("ai/apikey", { body: { key } }); S.ai = await api("ai"); S.aiBusy = false; renderAi("done"); }
    catch (e) { S.aiBusy = false; S.aiError = e.message; renderAi("apikey"); }
  },
  aiDisconnect: async () => {
    if (!confirm("Отключить ИИ? Доступ к вашему аккаунту будет удалён с сервера.")) return;
    try { await api("ai/disconnect", { body: {} }); S.ai = await api("ai"); renderAi("choose"); } catch (e) { fail(e); }
  },
  aiClose: async () => {
    clearTimeout(aiTimer);
    if (S.aiMode === "chatgpt" && S.ai?.login?.state === "waiting") api("ai/chatgpt/cancel", { body: {} }).catch(() => {});
    S.aiMode = null;
    try { S.me = { ...S.me, ...(await api("me")) }; lsSet("me", JSON.stringify(S.me)); meAt = Date.now(); } catch {}
    setupFinish("ai", S.ai?.kind ? "done" : "skipped");
  },
});

// ---------- Знакомство: интервью или импорт из ChatGPT → «Вот что я понял» ----------
const IMPORTANCE = [[3, "Главный"], [2, "Важный"], [1.5, "Обычный"], [1, "Фон"]];
const nearestW = (w) => IMPORTANCE.reduce((a, [v]) => (Math.abs(v - w) < Math.abs(a - w) ? v : a), 1.5);

function introRows(row) {
  return row("openIntro", "👋", "Рассказать о себе", "Интервью или перенос из ChatGPT");
}

function renderIntro(mode = S.introMode || "choose") {
  S.introMode = mode;
  const I0 = S.intro || {};
  if (mode === "interview") {
    const qs = I0.questions || [];
    const i = S.introQ ?? 0;
    const chat = qs.slice(0, i + 1).map((q, k) => `<div class="bub q">${esc(q.q)}</div>${k < i ? `<div class="bub a ${S.answers[q.key] ? "" : "skip"}">${esc(S.answers[q.key] || "Пропущено")}</div>` : ""}`).join("");
    setupScreen(`<div class="intro">
      <div class="intro-top"><button class="link" data-act="introBack">Назад</button><span>Вопрос ${i + 1} из ${qs.length}</span><button class="link" data-act="introNext" data-skip="1">Пропустить</button></div>
      <div class="chat">${chat}</div>
      <div class="intro-input">
        <textarea id="introAnswer" class="field" rows="3" placeholder="Ответ текстом — или нажмите микрофон">${esc(S.answers[qs[i]?.key] || "")}</textarea>
        <div class="intro-actions">
          ${S.me?.voice ? `<button class="round-btn mic ${S.introRec ? "on" : ""}" data-act="introMic" aria-label="Надиктовать">${S.introRec ? I.stop : I.mic}</button>` : ""}
          <button class="btn primary" data-act="introNext" ${S.introBusy ? "disabled" : ""}>${S.introBusy ? "Распознаю…" : i === qs.length - 1 ? "Готово" : "Дальше"}</button>
        </div>
      </div></div>`);
    const ta = $("#introAnswer");
    ta?.addEventListener("input", () => (S.answers[qs[i].key] = ta.value));
    view.scrollTop = view.scrollHeight;
    return;
  }
  if (mode === "import") {
    return setupScreen(`<div class="gate-box ai-box"><div class="ai-badge">🧠</div><h1 class="gate-h">Перенос из ChatGPT</h1>
      <ol class="gate-steps ai-steps">
        <li><span>Скопируйте промпт</span></li>
        <li><span>Вставьте его в ChatGPT — в том аккаунте, где он вас знает</span></li>
        <li><span>Скопируйте его ответ целиком и вставьте ниже</span></li>
      </ol>
      <div class="btn-row2"><button class="btn tinted" data-act="introCopyPrompt">Скопировать промпт</button><a class="btn gray" href="https://chatgpt.com/" target="_blank" rel="noopener">Открыть ChatGPT</a></div>
      <textarea id="importText" class="field import-text" rows="7" placeholder="Вставьте сюда ответ ChatGPT…">${esc(S.importText || "")}</textarea>
      ${S.introError ? `<p class="gate-err">${esc(S.introError)}</p>` : ""}
      <button class="btn primary" data-act="introParse" ${S.introBusy ? "disabled" : ""}>${S.introBusy ? "Разбираю…" : "Разобрать"}</button>
      <button class="link gate-cancel" data-act="introMode" data-m="choose">Назад</button></div>`);
  }
  if (mode === "analyzing") {
    return setupScreen(`<div class="gate-box"><div class="ai-badge">🧩</div><h1 class="gate-h">Собираю проекты и дела…</h1>
      <p class="gate-lead sm">${I0.ai ? "ИИ разбирает ответы — до пары минут." : "Секунду."}</p><div class="gate-status"><span class="spin">${I.activity}</span></div></div>`);
  }
  if (mode === "review") return renderReview();
  if (mode === "done") {
    const r = S.introResult || {};
    return setupScreen(`<div class="gate-box"><div class="ai-badge">🎉</div><h1 class="gate-h">Готово!</h1>
      <p class="gate-lead sm">Проектов: ${r.projects ?? 0}, задач: ${r.tasks ?? 0}${r.schedules ? `, расписаний: ${r.schedules}` : ""}. Все дела — во вкладке «Задачи», а «Сейчас» подскажет, с чего начать.</p>
      <button class="btn primary" data-act="introFinish">Начать</button></div>`);
  }
  setupScreen(`<div class="gate-box ai-box"><div class="ai-badge">👋</div><h1 class="gate-h">Давайте познакомимся</h1>
    <p class="gate-lead sm">Расскажите о себе — соберу ваши проекты и дела, и «Сейчас» сразу начнёт подсказывать. Пара минут.</p>
    <button class="ai-opt" data-act="introMode" data-m="interview"><b>Ответить на ${(I0.questions || []).length || 7} ${plural((I0.questions || []).length || 7, "вопрос", "вопроса", "вопросов")}</b><span>Текстом или голосом: чем занимаетесь, проекты, режим дня, расписание, что горит</span>${I.chev}</button>
    <button class="ai-opt" data-act="introMode" data-m="import"><b>Перенести из ChatGPT</b><span>Он уже многое о вас знает: скопируйте промпт, вставьте ответ</span>${I.chev}</button>
    <button class="link gate-cancel" data-act="introSkip">Пропустить — добавлю задачи сам</button></div>`);
}

function renderReview() {
  const d = S.draft;
  const projOpts = (sel) => `<option value="">Без проекта</option>${d.projects.map((p) => `<option value="${esc(p.short)}" ${p.short === sel ? "selected" : ""}>${esc(p.name)}</option>`).join("")}`;
  const due = (t) => (t.due_at ? `<span class="chip ${t.due_kind === "hard" ? "red" : ""}">${t.due_kind === "hard" ? "⚑ " : ""}${esc(dueLabel(t.due_at))}</span>` : "") + (t.waiting ? `<span class="chip indigo">жду</span>` : "");
  setupScreen(`<div class="review">
    <h1 class="gate-h">Вот что я понял</h1>
    <p class="gate-lead sm">Поправьте, если нужно, и сохраните.${S.intro?.ai === false ? " Разобрал без ИИ, по простым правилам — проверьте внимательнее." : ""}</p>
    <div class="section-h">Проекты</div>
    ${d.projects.length ? `<div class="group">${d.projects.map((p, i) => `<div class="row rv"><div class="grow">
        <input class="rv-in" data-k="p:${i}:name" value="${esc(p.name)}">
        <div class="segmented four rv-seg">${IMPORTANCE.map(([w, l]) => `<button class="${nearestW(p.weight) === w ? "on" : ""}" data-act="rvWeight" data-i="${i}" data-w="${w}">${l}</button>`).join("")}</div></div>
        <button class="mini-x" data-act="rvDel" data-what="p" data-i="${i}" aria-label="Убрать">${I.xmark}</button></div>`).join("")}</div>` : `<div class="footnote">Проектов не нашлось — задачи попадут в «Разное».</div>`}
    <div class="section-h">Задачи · ${d.tasks.length}</div>
    ${d.tasks.length ? `<div class="group">${d.tasks.map((t, i) => `<div class="row rv"><div class="grow">
        <input class="rv-in" data-k="t:${i}:title" value="${esc(t.title)}">
        <div class="rv-meta"><select class="rv-sel" data-k="t:${i}:project">${projOpts(t.project)}</select>${due(t)}</div></div>
        <button class="mini-x" data-act="rvDel" data-what="t" data-i="${i}" aria-label="Убрать">${I.xmark}</button></div>`).join("")}</div>` : `<div class="footnote">Задач не нашлось — их можно добавить потом в поле внизу.</div>`}
    <div class="section-h">Расписание</div>
    ${(d.schedules || []).length ? `<div class="group">${d.schedules.map((x, i) => `<div class="row rv"><span class="e">${SK[x.kind]?.[0] || "📌"}</span><div class="grow">
        <div class="t">${esc(x.name)}</div><div class="s">${esc(reviewSchedLine(x))}</div></div>
        <button class="mini-x" data-act="rvDel" data-what="s" data-i="${i}" aria-label="Убрать">${I.xmark}</button></div>`).join("")}</div>
      <div class="footnote">Поправить время, дни и дорогу можно потом: «Ещё» → «Расписание».</div>`
      : `<div class="footnote">Расписания не нашлось. Пары, уроки или работу по графику можно добавить потом: «Ещё» → «Расписание».</div>`}
    <div class="section-h">Режим дня</div>
    <div class="group"><label class="row"><div class="grow">Начинаю день</div><input type="time" class="rv-time" data-k="s:morning" value="${esc(d.settings.morning || "08:30")}"></label>
      <label class="row"><div class="grow">Не беспокоить с</div><input type="time" class="rv-time" data-k="s:quiet_from" value="${esc(d.settings.quiet_from || "23:00")}"></label></div>
    <div class="section-h">Контекст</div>
    <textarea class="field rv-ctx" data-k="c" rows="6">${esc(d.context)}</textarea>
    <div class="footnote">Что приложение знает о вас и проектах. Помогает ИИ подбирать дела.</div>
    ${S.introError ? `<p class="gate-err">${esc(S.introError)}</p>` : ""}
    <button class="btn primary rv-save" data-act="introSave" ${S.introBusy ? "disabled" : ""}>${S.introBusy ? "Сохраняю…" : "Сохранить"}</button>
    <button class="link gate-cancel" data-act="introMode" data-m="choose">Начать заново</button></div>`);
  view.querySelectorAll("[data-k]").forEach((el) => el.addEventListener("input", () => readReviewField(el)));
}

/** Расписание в черновике одной строкой: «Пн–Пт 09:00–18:00 · дорога 40 мин» */
function reviewSchedLine(x) {
  const groups = new Map();
  for (const it of x.items) {
    const k = `${it.start}–${it.end}${it.title && !["Работа", "Пары", "Уроки", "Занятия"].includes(it.title) ? ` ${it.title}` : ""}${it.parity ? (it.parity === "odd" ? " (нечёт.)" : " (чёт.)") : ""}`;
    groups.set(k, [...(groups.get(k) || []), it.wd]);
  }
  const parts = [...groups].map(([k, wds]) => `${daysLabel(wds)} ${k}`);
  return [parts.slice(0, 3).join("; ") + (parts.length > 3 ? ` и ещё ${parts.length - 3}` : ""), x.commute_min ? `дорога ${x.commute_min} мин` : null].filter(Boolean).join(" · ");
}

function readReviewField(el) {
  const [kind, i, f] = el.dataset.k.split(":");
  if (kind === "p") S.draft.projects[+i][f] = el.value;
  if (kind === "t") S.draft.tasks[+i][f] = f === "project" ? el.value || null : el.value;
  if (kind === "s") { S.draft.settings[i] = el.value || null; if (i === "morning") S.draft.settings.quiet_to = el.value || null; }
  if (kind === "c") S.draft.context = el.value;
}

async function introRecord() {
  if (S.introRec) { S.introRec.stop(); return; }
  try {
    const stream = await navigator.mediaDevices.getUserMedia({ audio: true });
    const type = ["audio/mp4", "audio/webm;codecs=opus", "audio/webm"].find((t) => window.MediaRecorder?.isTypeSupported?.(t)) || "";
    const r = new MediaRecorder(stream, type ? { mimeType: type } : undefined);
    const chunks = [];
    r.ondataavailable = (ev) => ev.data.size && chunks.push(ev.data);
    r.onstop = async () => {
      stream.getTracks().forEach((t) => t.stop());
      S.introRec = null;
      const blob = new Blob(chunks, { type: r.mimeType || "audio/mp4" });
      S.introBusy = true; renderIntro("interview");
      try {
        const { text } = await api("transcribe", { raw: blob, type: blob.type });
        const key = S.intro.questions[S.introQ].key;
        S.answers[key] = [S.answers[key], text].filter(Boolean).join(" ");
      } catch (e) { fail(e); }
      S.introBusy = false; renderIntro("interview");
    };
    r.start();
    S.introRec = r;
    renderIntro("interview");
  } catch { fail(new Error("Нет доступа к микрофону")); }
}

async function showDraft(p) {
  S.introBusy = true; S.introError = null;
  renderIntro("analyzing");
  try {
    const r = await p;
    S.draft = r.draft; S.intro = { ...S.intro, ai: r.ai };
    S.introBusy = false;
    renderIntro("review");
  } catch (e) {
    S.introBusy = false; S.introError = e.message;
    renderIntro(S.introFrom || "choose");
  }
}

function stepIntro() {
  return setupWait(async () => {
    S.answers = S.answers || {};
    S.introQ = 0; S.introError = null;
    try { S.intro = await api("intro"); } catch (e) { S.intro = { questions: [], prompt: "" }; }
    renderIntro("choose");
  });
}

Object.assign(ACT, {
  openIntro: () => setupFromMore(stepIntro),
  introMode: (el) => { S.introError = null; S.introQ = 0; renderIntro(el.dataset.m); },
  introSkip: () => setupFinish("intro", "skipped"),
  introBack: () => { if ((S.introQ ?? 0) === 0) return renderIntro("choose"); S.introQ--; renderIntro("interview"); },
  introMic: () => introRecord(),
  introNext: (el) => {
    const qs = S.intro.questions;
    const key = qs[S.introQ].key;
    if (el.dataset.skip) S.answers[key] = "";
    else S.answers[key] = ($("#introAnswer")?.value || "").trim();
    if (S.introQ < qs.length - 1) { S.introQ++; return renderIntro("interview"); }
    S.introFrom = "interview";
    showDraft(api("intro/analyze", { body: { answers: S.answers } }));
  },
  introCopyPrompt: async () => {
    try { await navigator.clipboard.writeText(S.intro.prompt); toast("<b>Промпт скопирован</b>Вставьте его в ChatGPT", 2500); }
    catch { openSheet(`<div class="sheet-top"><h3>Промпт</h3><button class="link" data-act="closeSheet">Готово</button></div><textarea class="field" rows="12" readonly>${esc(S.intro.prompt)}</textarea>`); }
  },
  introParse: () => {
    S.importText = $("#importText")?.value || "";
    if (S.importText.trim().length < 2) return;
    S.introFrom = "import";
    showDraft(api("import/parse", { body: { text: S.importText } }));
  },
  rvWeight: (el) => { S.draft.projects[+el.dataset.i].weight = +el.dataset.w; renderReview(); },
  rvDel: (el) => {
    const i = +el.dataset.i;
    if (el.dataset.what === "p") {
      const [p] = S.draft.projects.splice(i, 1);
      S.draft.tasks.forEach((t) => { if (t.project === p.short) t.project = null; });
    } else if (el.dataset.what === "s") S.draft.schedules.splice(i, 1);
    else S.draft.tasks.splice(i, 1);
    renderReview();
  },
  introSave: async () => {
    view.querySelectorAll("[data-k]").forEach((el) => readReviewField(el));
    S.draft.projects = S.draft.projects.filter((p) => p.name.trim());
    S.draft.tasks = S.draft.tasks.filter((t) => t.title.trim());
    S.introBusy = true; S.introError = null; renderReview();
    try {
      S.introResult = await api("intro/apply", { body: { draft: S.draft } });
      S.introBusy = false; S.answers = {}; S.importText = "";
      Object.keys(S.stale).forEach((k) => (S.stale[k] = true));
      S.now = null; S.tasks = null; S.week = null;
      renderIntro("done");
    } catch (e) { S.introBusy = false; S.introError = e.message; renderReview(); }
  },
  introFinish: () => { S.introMode = null; setupFinish("intro", "done"); if (S.started) { invalidate("now", "tasks", "day", "more"); load(S.tab, true); } },
});

/** Первые шаги пройдены (или пропущены) */
const SETUP_STEPS = ["tour", "install", "ai", "intro"];
const setupDone = (me) => SETUP_STEPS.every((k) => me?.onboarding?.[k]);
const SETUP_FNS = { tour: stepTour, install: stepInstall, ai: stepAi, intro: stepIntro };
async function runSetup() {
  // Новичку — часовой пояс из браузера (у владельца сервер его не меняет)
  if (!S.me?.owner && !setupDone(S.me)) {
    try { api("tz", { body: { tz: Intl.DateTimeFormat().resolvedOptions().timeZone } }).catch(() => {}); } catch {}
  }
  for (const k of SETUP_STEPS) if (!S.me?.onboarding?.[k]) await SETUP_FNS[k]();
}

// ---------- Старт ----------
document.querySelectorAll("[data-icon]").forEach((el) => (el.innerHTML = I[el.dataset.icon]));
autosize();
// Открыто из уведомления о регулярном деле — сразу «Сейчас» и честный пересчёт: время дела наступило
const fromPush = location.hash === "#now";
if (fromPush) history.replaceState(null, "", location.pathname + location.search);
function startApp() {
  if (S.started) return;
  S.started = true;
  if (MULTI) hideGate();
  loadCache();
  if (fromPush) S.tab = "now";
  setTab(S.tab); // с кэшем — мгновенно, без него — скелетон
  if (fromPush) load("now", true).then(() => render());
  api("meta").then((m) => { S.meta = m; saveCache(); render(); }).catch(fail);
  setTimeout(prefetch, 900);
}
if (MULTI) {
  const toAi = location.hash === "#ai";
  if (toAi) history.replaceState(null, "", location.pathname + location.search);
  boot().then(() => { if (toAi && S.started) ACT.openAi(); });
} else startApp();

// Service worker: оболочка приложения из кэша (быстрый холодный старт) и push-уведомления
if ("serviceWorker" in navigator) {
  navigator.serviceWorker.register("sw.js").catch(() => {});
  navigator.serviceWorker.addEventListener("message", (e) => {
    if (e.data?.type === "open" && MULTI && String(e.data.url || "").includes("#ai")) return ACT.openAi();
    if (e.data?.type === "open") { setTab("now"); load("now", true).then(() => render()); }
  });
}
