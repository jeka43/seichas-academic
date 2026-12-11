// Только для локальной проверки без Telegram: подтвердить последний запрос на вход, как будто человек нажал «Войти» в боте.
// npx tsx scripts/dev-confirm-login.ts <telegram_id> [Имя] [username]
import "dotenv/config";
import { unscoped } from "../src/db.js";
import { botAnswerLogin, botSawLogin } from "../src/auth.js";

if (process.env.NODE_ENV === "production") throw new Error("только для разработки");
const [tgId = "900001", name = "Тест", username = "tester"] = process.argv.slice(2);
const r = await unscoped.loginRequest.findFirst({ where: { kind: "login", status: "pending" }, orderBy: { id: "desc" } });
if (!r) throw new Error("нет ожидающих запросов на вход");
// код не хранится — имитируем «бот открыл ссылку» напрямую
await unscoped.loginRequest.update({ where: { id: r.id }, data: { status: "seen", tg_id: BigInt(tgId) } });
console.log(await botAnswerLogin(r.id, { id: Number(tgId), first_name: name, username }, true));
void botSawLogin; // в бою «открыл ссылку» делает бот по коду из /start login_<код>
await unscoped.$disconnect();
