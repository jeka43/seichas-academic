// Расписания для всех: вуз, школа, работа, дорога; исключения на день; пары владельца — как раньше.
import { afterAll, beforeAll, beforeEach, describe, expect, it, vi } from "vitest";
import http from "node:http";
import type { AddressInfo } from "node:net";

process.env.WEB_SECRET = "test-secret-0123456789abcdef";
process.env.BOT_USERNAME = "test_now_bot";
process.env.VAPID_PUBLIC_KEY = "";
process.env.VAPID_PRIVATE_KEY = "";

vi.mock("../src/tg.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/tg.js")>();
  const fn = () => vi.fn(async (..._a: unknown[]) => ({ message_id: 999 }));
  return { ...orig, tg: { sendWidget: fn(), editWidgetData: fn(), answerWidgetQuery: fn(), editCaption: fn(), sendRich: fn(), editRich: fn() } };
});

// Ссылки-календари из приложения качаются через safeGetText — в тестах отдаём календарь без сети
const ICS = [
  "BEGIN:VCALENDAR", "VERSION:2.0", "PRODID:-//test//RU",
  "BEGIN:VEVENT", "UID:alg", "DTSTART:20261102T060000Z", "DTEND:20261102T073000Z", "RRULE:FREQ=DAILY", "SUMMARY:Алгебра (Лекция)", "END:VEVENT",
  "BEGIN:VEVENT", "UID:spam", "DTSTART:20261102T060000Z", "DTEND:20261102T060100Z", "RRULE:FREQ=MINUTELY", "SUMMARY:Спам", "END:VEVENT",
  "END:VCALENDAR",
].join("\r\n");
const fetched: string[] = [];
vi.mock("../src/calendar/fetch.js", async (importOriginal) => {
  const orig = await importOriginal<typeof import("../src/calendar/fetch.js")>();
  return {
    ...orig,
    safeGetText: vi.fn(async (url: string) => {
      orig.checkUrl(url);
      fetched.push(url);
      if (url.includes("broken")) throw new Error("HTTP 403");
      return ICS;
    }),
  };
});

const { prisma, unscoped } = await import("../src/db.js");
const { OWNER_USER_ID, runAs, setFallbackUser } = await import("../src/user.js");
const { seedIfNeeded, getKey, getSettings, updateSettings } = await import("../src/settings.js");
const { handleWeb } = await import("../src/web/api.js");
const auth = await import("../src/auth.js");
const { buildSegments, computeWindow } = await import("../src/calendar/window.js");
const sch = await import("../src/calendar/schedules.js");
const intro = await import("../src/intro.js");
const { loadSegments } = await import("../src/planner/load.js");

let origin = "";
const server = http.createServer((req, res) => void handleWeb(req, res).then((ok) => { if (!ok) { res.writeHead(404); res.end(); } }));
beforeAll(async () => {
  setFallbackUser(null);
  await new Promise<void>((r) => server.listen(0, "127.0.0.1", r));
  origin = `http://127.0.0.1:${(server.address() as AddressInfo).port}`;
});
afterAll(async () => {
  server.close();
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await prisma.$disconnect();
});
beforeEach(async () => {
  fetched.length = 0;
  await unscoped.$executeRawUnsafe("TRUNCATE projects, tasks, recommendations, events, facts, calendar_events, settings, sessions, login_requests RESTART IDENTITY CASCADE");
  await unscoped.user.deleteMany({ where: { id: { not: OWNER_USER_ID } } });
  await runAs(OWNER_USER_ID, () => seedIfNeeded());
});

function browser(prefix = "/app") {
  let cookie = "";
  return {
    async call(p: string, body?: unknown) {
      const r = await fetch(origin + prefix + "/" + p, {
        method: body === undefined ? "GET" : "POST",
        headers: { ...(body === undefined ? {} : { "Content-Type": "application/json" }), ...(cookie ? { Cookie: cookie } : {}) },
        body: body === undefined ? undefined : JSON.stringify(body),
      });
      const set = r.headers.get("set-cookie");
      if (set) cookie = set.split(";")[0];
      const text = await r.text();
      return { status: r.status, text, json: (() => { try { return JSON.parse(text); } catch { return null; } })() as any }; // eslint-disable-line @typescript-eslint/no-explicit-any
    },
  };
}
async function login(tgId: number) {
  const b = browser();
  const s = (await b.call("api/auth/start", { consent: true })).json;
  const seen = await auth.botSawLogin(s.code, tgId);
  await auth.botAnswerLogin(seen!.id, { id: tgId, first_name: "Новичок" }, true);
  await b.call("api/auth/poll", { code: s.code, poll: s.poll });
  return { b, id: (await b.call("api/me")).json.id as number };
}
const owner = () => browser(`/${process.env.WEB_SECRET}`);

const TZ = "Europe/Moscow";
const at = (iso: string) => new Date(iso);
const meta = (m: Partial<import("../src/calendar/schedules.js").SchedMeta> & { source: string }) =>
  new Map([[m.source, { id: "x", kind: "work", name: "Офис", commute: 30, ics: false, ...m } as import("../src/calendar/schedules.js").SchedMeta]]);

describe("Отрезки дня из расписаний", () => {
  const work = { start_at: at("2026-11-24T06:00:00Z"), end_at: at("2026-11-24T15:00:00Z"), title: "Работа", busy: true, kind: "class", source: "manual#w" };

  it("работа: занято, дорога на работу и с работы по своему расписанию", () => {
    const segs = buildSegments([work], {}, 40, TZ, { meta: meta({ source: "manual#w" }) });
    expect(segs.map((s) => [s.kind, s.label, s.start.toISOString(), s.end.toISOString()])).toEqual([
      ["small", "дорога на работу", "2026-11-24T05:30:00.000Z", "2026-11-24T06:00:00.000Z"],
      ["busy", "«Работа»", "2026-11-24T06:00:00.000Z", "2026-11-24T15:00:00.000Z"],
      ["small", "дорога с работы", "2026-11-24T15:00:00.000Z", "2026-11-24T15:30:00.000Z"],
    ]);
    const w = computeWindow(at("2026-11-24T08:00:00Z"), segs, TZ, "23:00", "08:00");
    expect(w.windowNote).toContain("сейчас «Работа» до 18:00");
  });

  it("«сегодня не иду» убирает и занятие, и дорогу — только в этот день", () => {
    const tomorrow = { ...work, start_at: at("2026-11-25T06:00:00Z"), end_at: at("2026-11-25T15:00:00Z") };
    const marks = { [sch.markKey("2026-11-24", "manual#w", "Работа")]: 0 };
    const segs = buildSegments([work, tomorrow], {}, 0, TZ, { meta: meta({ source: "manual#w" }), marks });
    expect(segs.every((s) => s.start >= at("2026-11-25T00:00:00Z"))).toBe(true);
    expect(segs).toHaveLength(3);
  });

  it("«сегодня из дома»: занятие остаётся, дороги нет; «только мелочи» на день", () => {
    const home = { [sch.homeKey("2026-11-24", "manual#w")]: 1, [sch.markKey("2026-11-24", "manual#w", "Работа")]: 2 };
    const segs = buildSegments([work], { Работа: 3 }, 0, TZ, { meta: meta({ source: "manual#w" }), marks: home });
    expect(segs.map((s) => [s.kind, s.label])).toEqual([["small", "«Работа»"]]);
  });

  it("школа и вуз — свои подписи; без расписания в списке — как пары раньше", () => {
    const lesson = { ...work, title: "Алгебра", source: "manual#s" };
    expect(buildSegments([lesson], {}, 0, TZ, { meta: meta({ source: "manual#s", kind: "school", commute: 15 }) }).map((s) => s.label))
      .toEqual(["дорога в школу", "урок «Алгебра»", "дорога из школы"]);
    const pair = { ...work, title: "Базы данных (Лекция)", source: "uni.example#1" };
    expect(buildSegments([pair], {}, 40, TZ).map((s) => s.label)).toEqual(["дорога в вуз", "пара «Базы данных»", "дорога из вуза"]);
  });

  it("два расписания в один день: у каждого своя дорога", () => {
    const lesson = { ...work, start_at: at("2026-11-24T05:00:00Z"), end_at: at("2026-11-24T07:00:00Z"), title: "Матан", source: "manual#u" };
    const late = { ...work, start_at: at("2026-11-24T12:00:00Z"), end_at: at("2026-11-24T18:00:00Z") };
    const m = new Map([...meta({ source: "manual#w", commute: 20 }), ...meta({ source: "manual#u", kind: "uni", commute: 50 })]);
    const segs = buildSegments([lesson, late], {}, 0, TZ, { meta: m }).filter((s) => s.label.startsWith("дорога"));
    expect(segs.map((s) => [s.label, (+s.end - +s.start) / 60000])).toEqual([
      ["дорога в вуз", 50], ["дорога из вуза", 50], ["дорога на работу", 20], ["дорога с работы", 20],
    ]);
  });
});

describe("Ручная неделя", () => {
  const base: import("../src/calendar/schedules.js").Schedule = {
    id: "u1", kind: "uni", name: "Вуз", commute_min: 40, url: null, odd_monday: "2026-11-23", from: null, to: null,
    items: [
      { id: "a", wd: 1, start: "09:00", end: "10:30", title: "Матан", parity: "odd" },
      { id: "b", wd: 1, start: "10:40", end: "12:10", title: "Физика", parity: "even" },
      { id: "c", wd: 3, start: "13:00", end: "14:30", title: "История", parity: null },
    ],
  };

  it("чётные и нечётные недели, дни недели, время в часовом поясе", () => {
    const rows = sch.generateManual(base, TZ, at("2026-11-23T08:00:00Z"), 0, 14);
    expect(rows.map((r) => [r.title, r.start_at.toISOString()])).toEqual([
      ["Матан", "2026-11-23T06:00:00.000Z"], ["История", "2026-11-25T10:00:00.000Z"],
      ["Физика", "2026-11-30T07:40:00.000Z"], ["История", "2026-12-02T10:00:00.000Z"],
    ]);
    expect(rows.every((r) => r.kind === "class" && r.source === "manual#u1")).toBe(true);
  });

  it("даты действия (семестр) и ночная смена через полночь", () => {
    const rows = sch.generateManual({ ...base, from: "2026-11-25", to: "2026-11-30" }, TZ, at("2026-11-23T08:00:00Z"), 0, 14);
    expect(rows.map((r) => r.title)).toEqual(["История", "Физика"]);
    const night = sch.generateManual({ ...base, odd_monday: null, items: [{ id: "n", wd: 5, start: "22:00", end: "06:00", title: "Смена", parity: null }] }, TZ, at("2026-11-23T08:00:00Z"), 0, 7);
    expect([night[0].start_at.toISOString(), night[0].end_at.toISOString()]).toEqual(["2026-11-27T19:00:00.000Z", "2026-11-28T03:00:00.000Z"]);
  });

  it("чётность от ответа «эта неделя — чётная»", () => {
    const odd = sch.oddMondayFor("2026-11-26", "even");
    expect(odd).toBe("2026-11-16");
    expect(sch.parityOf("2026-11-26", odd)).toBe("even");
    expect(sch.parityOf("2026-12-03", odd)).toBe("odd");
    expect(sch.parityOf("2026-11-26", null)).toBeNull();
  });
});

describe("Расписания в приложении", () => {
  const WORK = { id: null, kind: "work", name: "Офис", commute_min: 30, items: [1, 2, 3, 4, 5, 6, 7].map((wd) => ({ wd, start: "10:00", end: "18:00", title: "Работа", parity: null })) };

  it("ручное расписание: блоки в плане дня, дорога, «сегодня не иду» и «из дома»; у других людей его нет", async () => {
    const { b } = await login(9101);
    const r = await b.call("api/schedules", WORK);
    expect(r.status).toBe(200);
    expect(r.json.events).toBeGreaterThan(20);
    expect(r.json.schedules).toMatchObject([{ kind: "work", name: "Офис", commute_min: 30, type: "manual", events: r.json.events }]);

    let day = (await b.call("api/today?day=0")).json;
    const block = day.items.find((x: { kind: string }) => x.kind === "class");
    expect(block).toMatchObject({ title: "Работа", sched: "work", rating: null, eff: 3, mark: null });
    expect(day.items.filter((x: { kind: string }) => x.kind === "commute").map((x: { title: string }) => x.title)).toEqual(["дорога на работу", "дорога с работы"]);
    expect(day.scheds).toMatchObject([{ name: "Офис", commute: 30, home: false }]);
    expect(day.unrated).toBe(0); // работа по умолчанию «занят» — не спрашиваем

    // Сегодня из дома: дороги нет, работа на месте
    await b.call("api/schedules/mark", { date: day.day_key, source: block.source, home: true });
    day = (await b.call("api/today?day=0")).json;
    expect(day.items.some((x: { kind: string }) => x.kind === "commute")).toBe(false);
    expect(day.scheds[0].home).toBe(true);
    // Сегодня не иду: блок свободен; завтра — как обычно
    await b.call("api/schedules/mark", { date: day.day_key, source: block.source, title: "Работа", rating: 0 });
    day = (await b.call("api/today?day=0")).json;
    expect(day.items.find((x: { kind: string }) => x.kind === "class")).toMatchObject({ eff: 0, mark: 0 });
    const tomorrow = (await b.call("api/today?day=1")).json;
    expect(tomorrow.items.find((x: { kind: string }) => x.kind === "class")).toMatchObject({ eff: 3, mark: null });
    expect(tomorrow.items.filter((x: { kind: string }) => x.kind === "commute")).toHaveLength(2);
    // Как обычно
    await b.call("api/schedules/mark", { date: day.day_key, source: block.source, title: "Работа", rating: null });
    expect((await b.call("api/today?day=0")).json.items.find((x: { kind: string }) => x.kind === "class").eff).toBe(3);

    // Неделя: «работа» в подписи дня
    expect((await b.call("api/week?offset=0")).json.days[0].blocks).toEqual({ work: 1 });

    // Другой человек не видит ни расписания, ни блоков, и не может отметить чужой источник
    const other = await login(9102);
    expect((await other.b.call("api/schedules")).json.schedules).toEqual([]);
    expect((await other.b.call("api/today?day=0")).json.items).toEqual([]);
    expect((await other.b.call("api/schedules/mark", { date: day.day_key, source: block.source, home: true })).status).toBe(404);
    // и у владельца ничего не появилось
    expect((await owner().call("api/schedules")).json.schedules).toEqual([]);
  });

  it("правка и удаление: занятия пересобираются, после удаления блоков нет", async () => {
    const { b, id } = await login(9103);
    const { id: sid } = (await b.call("api/schedules", WORK)).json;
    const r = await b.call("api/schedules", { ...WORK, id: sid, commute_min: 0, items: [{ wd: 1, start: "09:00", end: "13:00", title: "Работа", parity: null }] });
    expect(r.json.schedules[0]).toMatchObject({ id: sid, commute_min: 0, items: [{ wd: 1, start: "09:00", end: "13:00" }] });
    expect(r.json.events).toBeLessThanOrEqual(6);
    const segs = await runAs(id, () => loadSegments(new Date(Date.now() - 86400_000), new Date(Date.now() + 14 * 86400_000)));
    expect(segs.some((s) => s.label.startsWith("дорога"))).toBe(false);
    expect((await b.call("api/schedules/delete", { id: sid })).json.schedules).toEqual([]);
    expect(await runAs(id, () => prisma.calendarEvent.count())).toBe(0);
  });

  it("проверки: пустая неделя, начало = конец, лимит, чужой id", async () => {
    const { b } = await login(9104);
    expect((await b.call("api/schedules", { ...WORK, items: [] })).status).toBe(422);
    expect((await b.call("api/schedules", { ...WORK, items: [{ wd: 1, start: "09:00", end: "09:00", title: "Работа", parity: null }] })).status).toBe(422);
    expect((await b.call("api/schedules", { ...WORK, id: "deadbeef0000" })).status).toBe(404);
    expect((await b.call("api/schedules", { ...WORK, kind: "hack" })).status).toBe(400);
  });

  it("ссылка-календарь: качается безопасно, частые повторы отброшены, ссылка наружу не отдаётся", async () => {
    const { b } = await login(9105);
    const url = "https://calendar.example.org/private-0123456789abcdef/basic.ics";
    const r = await b.call("api/schedules", { id: null, kind: "uni", name: "Вуз", commute_min: 45, url, items: [] });
    expect(r.status).toBe(200);
    expect(fetched).toEqual([url]);
    expect(r.json.error).toBeNull();
    const list = await b.call("api/schedules");
    expect(list.text).not.toContain("private-0123456789abcdef");
    expect(list.json.schedules[0]).toMatchObject({ type: "ics", host: "calendar.example.org", commute_min: 45 });
    expect(list.json.schedules[0].subjects.map((x: { key: string }) => x.key)).toEqual(["Алгебра (Лекция)"]); // «Спам» раз в минуту — не развёрнут
    // Пары из ссылки без оценки — спрашиваем, как у владельца
    const day = (await b.call("api/today?day=0")).json;
    expect(day.unrated).toBe(1);
    expect(day.unrated_noun).toBe("пар");
    // Повторно ту же ссылку — нельзя; внутренние адреса и http — нельзя
    expect((await b.call("api/schedules", { id: null, kind: "uni", name: "Ещё", commute_min: 0, url, items: [] })).json.error).toBe("Это расписание уже добавлено");
    for (const bad of ["http://calendar.example.org/a.ics", "https://localhost/a.ics", "https://127.0.0.1/a.ics", "https://10.0.0.5/a.ics", "https://db:5432/x", "https://calendar.example.org:8443/a.ics"]) {
      const x = await b.call("api/schedules", { id: null, kind: "other", name: "X", commute_min: 0, url: bad, items: [] });
      expect([bad, x.status]).toEqual([bad, 422]);
    }
  });

  it("ссылка не открылась: расписание сохранено, ошибка видна", async () => {
    const { b } = await login(9106);
    const r = await b.call("api/schedules", { id: null, kind: "school", name: "Школа", commute_min: 10, url: "https://school.example.org/broken.ics", items: [] });
    expect(r.json).toMatchObject({ events: 0, error: "HTTP 403" });
    expect(r.json.schedules[0]).toMatchObject({ error: "HTTP 403", events: 0 });
  });
});

describe("Пары владельца — первое расписание", () => {
  const URL0 = "https://uni.example/owner-secret-feed.ics";

  async function ownerPairs() {
    await runAs(OWNER_USER_ID, async () => {
      await updateSettings({ classes_url: URL0, commute_min: 40 });
      const start = new Date(Date.now() + 86400_000);
      start.setUTCHours(6, 0, 0, 0);
      await prisma.calendarEvent.create({ data: { uid: "p1", source: sch.sourceKey(URL0), kind: "class", title: "Базы данных (Лекция)", start_at: start, end_at: new Date(+start + 90 * 60000), busy: true } });
    });
  }

  it("видны как «Вуз» со ссылкой и дорогой; ссылка не отдаётся; дорогу можно поменять — бот видит то же", async () => {
    await ownerPairs();
    const o = owner();
    const list = await o.call("api/schedules");
    expect(list.text).not.toContain("owner-secret-feed");
    expect(list.json.schedules).toMatchObject([{ id: "classes", legacy: true, kind: "uni", name: "Вуз", commute_min: 40, type: "ics", host: "uni.example", events: 1 }]);
    expect(list.json.schedules[0].subjects).toMatchObject([{ key: "Базы данных (Лекция)", short: "Базы данных · лек", rating: null }]);
    const r = await o.call("api/schedules", { id: "classes", kind: "uni", name: "Вуз", commute_min: 30, items: [] });
    expect(r.status).toBe(200);
    const s = await runAs(OWNER_USER_ID, () => getSettings());
    expect(s).toMatchObject({ classes_url: URL0, commute_min: 30 });
    // новое расписание у владельца рядом с парами; пары остаются первыми
    await o.call("api/schedules", { id: null, kind: "work", name: "Подработка", commute_min: 20, items: [{ wd: 6, start: "10:00", end: "16:00", title: "Смена", parity: null }] });
    expect((await o.call("api/schedules")).json.schedules.map((x: { id: string }) => x.id)[0]).toBe("classes");
    expect(await runAs(OWNER_USER_ID, () => getKey("schedules", []))).toHaveLength(1);
  });

  it("исключение на день для пары владельца; удаление пар — как /classes off", async () => {
    await ownerPairs();
    const o = owner();
    const tomorrow = (await o.call("api/today?day=1")).json;
    const pair = tomorrow.items.find((x: { kind: string }) => x.kind === "class");
    expect(pair).toMatchObject({ sched: "uni", eff: 3, rating: null });
    expect(tomorrow.items.filter((x: { kind: string }) => x.kind === "commute").map((x: { title: string }) => x.title)).toEqual(["дорога в вуз", "дорога из вуза"]);
    await o.call("api/schedules/mark", { date: tomorrow.day_key, source: pair.source, title: pair.key, rating: 0 });
    const after = (await o.call("api/today?day=1")).json;
    expect(after.items.filter((x: { kind: string }) => x.kind === "commute")).toEqual([]);
    expect(after.items.find((x: { kind: string }) => x.kind === "class")).toMatchObject({ eff: 0, mark: 0, rating: null });
    expect(await runAs(OWNER_USER_ID, () => getKey("class_ratings", {}))).toEqual({}); // постоянная оценка не тронута
    await o.call("api/schedules/delete", { id: "classes" });
    expect((await runAs(OWNER_USER_ID, () => getSettings())).classes_url).toBeNull();
  });
});

describe("Знакомство: расписание", () => {
  it("ответ своими словами → расписание; сохраняется ручной неделей", async () => {
    const { b, id } = await login(9201);
    const answers = { about: "Студентка и бариста", projects: "Диплом", priorities: "", routine: "", schedule: "Пары по будням с 9:00 до 14:30. Работа сб, вс 10-20, дорога 40 минут", urgent: "", other: "" };
    const d = (await b.call("api/intro/analyze", { answers })).json.draft;
    expect(d.schedules.map((x: { kind: string; name: string; commute_min: number }) => [x.kind, x.name, x.commute_min])).toEqual([["uni", "Вуз", 40], ["work", "Работа", 0]]);
    expect(d.schedules[1].items.map((x: { wd: number }) => x.wd)).toEqual([6, 7]);
    const r = (await b.call("api/intro/apply", { draft: d })).json;
    expect(r).toMatchObject({ schedules: 2 });
    expect((await b.call("api/intro/apply", { draft: d })).json.schedules).toBe(0); // повтор не дублирует
    expect(await runAs(id, () => prisma.calendarEvent.count())).toBeGreaterThan(20);
  });

  it("ответ ChatGPT с расписанием; неверные записи пропускаются, а не ломают импорт", () => {
    const data = intro.parseImportText(JSON.stringify({
      format: "now-import/v1", about: "Учитель", projects: [], tasks: [],
      schedules: [
        { kind: "school", name: "Школа №5", commute_min: 25, items: [
          { day: 1, start: "8:30", end: "14:00", title: "Уроки", weeks: "all" },
          { day: "пятница", start: "08:30", end: "12:00", title: "Уроки", weeks: null },
          { day: 9, start: "08:30", end: "12:00", title: "Неверный день" },
        ] },
        { kind: "work", name: "Пусто", items: [] },
        "мусор",
      ],
    }))!;
    const d = intro.draftFromImport(data, TZ);
    expect(d.schedules).toEqual([{ kind: "school", name: "Школа №5", commute_min: 25, items: [
      { wd: 1, start: "08:30", end: "14:00", title: "Уроки", parity: null }, { wd: 5, start: "08:30", end: "12:00", title: "Уроки", parity: null },
    ] }]);
  });

  it("разбор без ИИ: дни, время, дорога, названия; «2 через 2» и «2-3 раза» — не расписание", () => {
    expect(intro.parseScheduleText("пн, ср, пт 10:00-12:00 английский; вт 18-20 бассейн")[0].items.map((x) => `${x.wd} ${x.start} ${x.title}`))
      .toEqual(["1 10:00 Английский", "3 10:00 Английский", "5 10:00 Английский", "2 18:00 Бассейн"]);
    expect(intro.parseScheduleText("уроки 8:30–14:00, до школы 15 мин")).toMatchObject([{ kind: "school", commute_min: 15 }]);
    expect(intro.parseScheduleText("смены 2 через 2 с 8 до 20")).toEqual([]);
    expect(intro.parseScheduleText("хожу в бассейн 2-3 раза в неделю")).toEqual([]);
    expect(intro.commuteFrom("ехать минут 50")).toBe(50);
    expect(intro.commuteFrom("дорога около часа")).toBe(60);
    expect(intro.daysIn("с понедельника по пятницу")).toEqual([1, 2, 3, 4, 5]);
  });
});
