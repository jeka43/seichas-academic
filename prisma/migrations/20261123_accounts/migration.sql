-- Аккаунты: таблица users и user_id во всех таблицах данных.
-- Все строки, созданные до аккаунтов, принадлежат владельцу (users.id = 1). Ни одна строка не удаляется.
-- Одна транзакция: либо всё, либо ничего.
BEGIN;

-- Пользователи; владелец — id 1
CREATE TABLE "users" (
    "id" SERIAL NOT NULL,
    "tg_id" BIGINT,
    "name" TEXT,
    "plan" TEXT NOT NULL DEFAULT 'free',
    "status" TEXT NOT NULL DEFAULT 'active',
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3),

    CONSTRAINT "users_pkey" PRIMARY KEY ("id")
);
CREATE UNIQUE INDEX "users_tg_id_key" ON "users"("tg_id");
INSERT INTO "users" ("id", "name") VALUES (1, 'Владелец');
SELECT setval(pg_get_serial_sequence('"users"', 'id'), 1, true);

-- user_id: существующие строки сразу получают 1 (владелец), дальше default 0 —
-- пользователя 0 нет, и запись без user_id упадёт на внешнем ключе
ALTER TABLE "projects" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "projects" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "tasks" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "tasks" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "recommendations" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "recommendations" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "events" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "events" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "facts" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "facts" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "calendar_events" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "calendar_events" ALTER COLUMN "user_id" SET DEFAULT 0;
ALTER TABLE "settings" ADD COLUMN "user_id" INTEGER NOT NULL DEFAULT 1;
ALTER TABLE "settings" ALTER COLUMN "user_id" SET DEFAULT 0;

-- Уникальность — в пределах пользователя
ALTER TABLE "settings" DROP CONSTRAINT "settings_pkey";
ALTER TABLE "settings" ADD CONSTRAINT "settings_pkey" PRIMARY KEY ("user_id", "key");
DROP INDEX "projects_short_key";
CREATE UNIQUE INDEX "projects_user_id_short_key" ON "projects"("user_id", "short");
DROP INDEX "events_idempotency_key_key";
CREATE UNIQUE INDEX "events_user_id_idempotency_key_key" ON "events"("user_id", "idempotency_key");
DROP INDEX "calendar_events_source_uid_start_at_key";
CREATE UNIQUE INDEX "calendar_events_user_id_source_uid_start_at_key" ON "calendar_events"("user_id", "source", "uid", "start_at");

-- Индексы для выборок по пользователю
CREATE INDEX "tasks_user_id_status_idx" ON "tasks"("user_id", "status");
CREATE INDEX "recommendations_user_id_id_idx" ON "recommendations"("user_id", "id");
CREATE INDEX "events_user_id_ts_idx" ON "events"("user_id", "ts");
CREATE INDEX "facts_user_id_idx" ON "facts"("user_id");
CREATE INDEX "calendar_events_user_id_start_at_idx" ON "calendar_events"("user_id", "start_at");

-- Внешние ключи на users
ALTER TABLE "projects" ADD CONSTRAINT "projects_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "tasks" ADD CONSTRAINT "tasks_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "recommendations" ADD CONSTRAINT "recommendations_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "events" ADD CONSTRAINT "events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "facts" ADD CONSTRAINT "facts_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "calendar_events" ADD CONSTRAINT "calendar_events_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;
ALTER TABLE "settings" ADD CONSTRAINT "settings_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;

COMMIT;
