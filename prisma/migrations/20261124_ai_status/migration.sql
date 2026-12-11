-- Статус своего ИИ: вход сброшен — приложение просит войти снова. Только новые колонки.
BEGIN;

-- AlterTable
ALTER TABLE "ai_credentials" ADD COLUMN     "failed_at" TIMESTAMP(3),
ADD COLUMN     "status" TEXT NOT NULL DEFAULT 'ok';


COMMIT;
