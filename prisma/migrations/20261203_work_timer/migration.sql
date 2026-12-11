-- Таймер «Я работаю»: доля времени без задачи записывается на проект. Только новая колонка.
BEGIN;

-- AlterTable
ALTER TABLE "events" ADD COLUMN     "project_id" INTEGER;


COMMIT;
