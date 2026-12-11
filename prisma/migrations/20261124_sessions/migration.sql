-- Вход: сессии и запросы на вход через Telegram. Только новые таблицы и колонки — существующие данные не меняются.
BEGIN;

-- AlterTable
ALTER TABLE "users" ADD COLUMN     "accepted_terms_at" TIMESTAMP(3),
ADD COLUMN     "tg_username" TEXT;

-- CreateTable
CREATE TABLE "sessions" (
    "id" TEXT NOT NULL,
    "user_id" INTEGER NOT NULL,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "last_seen_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,
    "ua" TEXT,

    CONSTRAINT "sessions_pkey" PRIMARY KEY ("id")
);

-- CreateTable
CREATE TABLE "login_requests" (
    "id" SERIAL NOT NULL,
    "kind" TEXT NOT NULL DEFAULT 'login',
    "code_hash" TEXT NOT NULL,
    "poll_hash" TEXT,
    "status" TEXT NOT NULL DEFAULT 'pending',
    "tg_id" BIGINT,
    "user_id" INTEGER,
    "consent" BOOLEAN NOT NULL DEFAULT false,
    "ua" TEXT,
    "created_at" TIMESTAMP(3) NOT NULL DEFAULT CURRENT_TIMESTAMP,
    "expires_at" TIMESTAMP(3) NOT NULL,

    CONSTRAINT "login_requests_pkey" PRIMARY KEY ("id")
);

-- CreateIndex
CREATE INDEX "sessions_user_id_idx" ON "sessions"("user_id");

-- CreateIndex
CREATE UNIQUE INDEX "login_requests_code_hash_key" ON "login_requests"("code_hash");

-- CreateIndex
CREATE INDEX "login_requests_expires_at_idx" ON "login_requests"("expires_at");

-- AddForeignKey
ALTER TABLE "sessions" ADD CONSTRAINT "sessions_user_id_fkey" FOREIGN KEY ("user_id") REFERENCES "users"("id") ON DELETE CASCADE ON UPDATE CASCADE;


COMMIT;
