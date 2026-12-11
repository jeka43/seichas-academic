import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "./generated/prisma/client.js";
import { config } from "./config.js";
import { currentUserId } from "./user.js";

const base = new PrismaClient({
  adapter: new PrismaPg({ connectionString: config.databaseUrl }),
});

/** Модели с данными пользователя: в каждом запросе к ним — user_id текущего пользователя */
const SCOPED = new Set(["Project", "Task", "Recommendation", "Event", "Fact", "CalendarEvent", "Setting", "AiCredential"]);

type Args = { where?: Record<string, unknown>; data?: unknown; create?: Record<string, unknown>; update?: Record<string, unknown> };

function noUserIdChange(data: unknown): void {
  const rows = Array.isArray(data) ? data : [data];
  for (const d of rows) if (d && typeof d === "object" && "user_id" in d) throw new Error("user_id нельзя менять");
}

/**
 * Клиент для всего кода приложения. Сам подставляет user_id:
 * - чтение, изменение, удаление, подсчёт — только строки текущего пользователя (where … AND user_id);
 * - создание — строка получает user_id текущего пользователя;
 * - без текущего пользователя (вне runAs) — ошибка, а не «все данные».
 * Чужую строку по id не найти и не изменить: update/delete по чужому id — «запись не найдена».
 */
export const prisma = base.$extends({
  name: "user-scope",
  query: {
    $allModels: {
      async $allOperations({ model, operation, args, query }) {
        if (!SCOPED.has(model)) return query(args);
        const user_id = currentUserId();
        const a = { ...(args as Args) };
        switch (operation) {
          case "create":
            noUserIdChange(a.data);
            a.data = { ...(a.data as object), user_id };
            break;
          case "createMany":
          case "createManyAndReturn":
            noUserIdChange(a.data);
            a.data = Array.isArray(a.data) ? a.data.map((d) => ({ ...d, user_id })) : { ...(a.data as object), user_id };
            break;
          case "upsert":
            noUserIdChange(a.create);
            noUserIdChange(a.update);
            a.where = { ...a.where, user_id };
            a.create = { ...a.create, user_id };
            break;
          case "update":
          case "updateMany":
          case "updateManyAndReturn":
            noUserIdChange(a.data);
            a.where = { ...a.where, user_id };
            break;
          case "findUnique":
          case "findUniqueOrThrow":
          case "findFirst":
          case "findFirstOrThrow":
          case "findMany":
          case "count":
          case "aggregate":
          case "groupBy":
          case "delete":
          case "deleteMany":
            a.where = { ...a.where, user_id };
            break;
          default:
            throw new Error(`операция ${model}.${operation} не поддерживается разделением по пользователям`);
        }
        return query(a as typeof args);
      },
    },
  },
});

/**
 * Клиент без разделения по пользователям. Только для таблицы users, служебных задач (перебор пользователей в тике)
 * и тестов. Данные пользователей через него не читать.
 */
export const unscoped = base;

export type { Task, Project, Recommendation, Event, Fact, CalendarEvent, User } from "./generated/prisma/client.js";
