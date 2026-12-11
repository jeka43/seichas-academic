// Текущий пользователь запроса. Каждый вход в систему (HTTP-запрос, апдейт бота, тик расписания) выполняется
// внутри runAs(userId, …); всё, что вызвано оттуда, включая await и таймеры, видит этого пользователя.
// Без пользователя запросы к данным падают (см. src/db.ts) — чужие данные не покажутся «по ошибке».
import { AsyncLocalStorage } from "node:async_hooks";

/** Владелец: данные, созданные до аккаунтов, Telegram-бот, Google Doc и Codex на сервере */
export const OWNER_USER_ID = 1;

const als = new AsyncLocalStorage<{ userId: number }>();

// Пользователь по умолчанию — только для тестов (DB_DEFAULT_USER в vitest.config.ts: старые тесты работают как владелец)
// и разовых скриптов из scripts/ (setFallbackUser(OWNER_USER_ID)). В боевом процессе его нет — без runAs запрос падает.
let fallbackUserId: number | null = process.env.DB_DEFAULT_USER ? Number(process.env.DB_DEFAULT_USER) : null;
export function setFallbackUser(id: number | null): void {
  fallbackUserId = id;
}

export function runAs<T>(userId: number, fn: () => T): T {
  if (!Number.isInteger(userId) || userId <= 0) throw new Error(`неверный пользователь: ${userId}`);
  return als.run({ userId }, () => {
    const r = fn();
    // Запросы Prisma ленивые: выполняются при первом .then(). Запускаем их здесь, внутри контекста, —
    // иначе `await runAs(id, () => prisma.task.create(…))` выполнил бы запрос уже снаружи, без пользователя.
    if (r && typeof (r as { then?: unknown }).then === "function") {
      return (r as unknown as PromiseLike<unknown>).then((x) => x) as T;
    }
    return r;
  });
}

export function maybeUserId(): number | null {
  return als.getStore()?.userId ?? fallbackUserId;
}

export function currentUserId(): number {
  const id = maybeUserId();
  if (id === null) throw new Error("нет текущего пользователя: вызов вне runAs()");
  return id;
}

export const isOwnerUser = (): boolean => maybeUserId() === OWNER_USER_ID;

/** Состояние в памяти процесса, своё у каждого пользователя (таймеры, «когда последний раз…») */
export function perUser<T>(init: () => T): { get(): T; set(v: T): void; clear(): void } {
  const m = new Map<number, T>();
  return {
    get() {
      const id = currentUserId();
      if (!m.has(id)) m.set(id, init());
      return m.get(id) as T;
    },
    set(v: T) {
      m.set(currentUserId(), v);
    },
    clear() {
      m.clear();
    },
  };
}
