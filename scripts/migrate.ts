// Миграции схемы при старте контейнера (вместо `prisma db push`, который мог бы уронить старт или потерять данные).
// 1. База создана раньше через `db push` (таблицы есть, истории миграций нет) — отмечаем базовую миграцию 0_init
//    как уже применённую: она в точности повторяет ту схему (проверено `prisma migrate diff` на копии боевой базы).
// 2. `prisma migrate deploy` применяет остальные миграции по порядку, каждую в своей транзакции.
import "dotenv/config";
import { execFileSync } from "node:child_process";
import pg from "pg";

const url = process.env.DATABASE_URL;
if (!url) throw new Error("Не задана переменная окружения DATABASE_URL");

const client = new pg.Client({ connectionString: url });
await client.connect();
const exists = async (table: string) =>
  (await client.query("select to_regclass($1) is not null as ok", [`public.${table}`])).rows[0].ok as boolean;
const [hasHistory, hasTasks] = [await exists("_prisma_migrations"), await exists("tasks")];
await client.end();

const prisma = (...args: string[]) => execFileSync("npx", ["prisma", ...args], { stdio: "inherit" });

if (!hasHistory && hasTasks) {
  console.log("migrate: база создана до миграций — отмечаю 0_init как применённую");
  prisma("migrate", "resolve", "--applied", "0_init");
}
prisma("migrate", "deploy");
