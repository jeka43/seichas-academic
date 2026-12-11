#!/usr/bin/env node
// Поддельный Codex CLI для тестов: login (по ссылке), login --device-auth, login --with-api-key, exec -o <файл>.
// exec отвечает тем, что видит: утекли ли секреты в окружение, выключены ли команды, какой вход, обновляет «токены».
import { existsSync, readFileSync, writeFileSync } from "node:fs";
import path from "node:path";

const args = process.argv.slice(2);
const home = process.env.CODEX_HOME;
if (args[0] === "login" && args[1] === "--device-auth") {
  process.stdout.write("Follow these steps:\n1. Open this link\n   \x1b[94mhttps://auth.openai.com/codex/device\x1b[0m\n2. Enter this one-time code \x1b[90m(expires in 15 minutes)\x1b[0m\n   \x1b[94mABCD-EFGHI\x1b[0m\n");
  setTimeout(() => {
    // Окружение Codex очищено, поэтому «вход не удался» задаётся файлом-меткой рядом с каталогами пользователей
    if (!existsSync(path.join(path.dirname(home), "FAIL_LOGIN"))) {
      writeFileSync(path.join(home, "auth.json"), JSON.stringify({ tokens: { access_token: "fake-access-1", refresh_token: "fake-refresh" } }));
      process.exit(0);
    }
    process.stderr.write("Error: device code login is not enabled for this workspace (403 Forbidden)\n");
    process.exit(1);
  }, 300);
} else if (args[0] === "login" && args.length === 1) {
  // Вход по ссылке, как настоящий `codex login`: локальный сервер 127.0.0.1:1455 ждёт ответ OpenAI с кодом
  const http = await import("node:http");
  const state = "st" + Math.random().toString(36).slice(2, 12);
  setTimeout(() => process.exit(1), 60_000).unref(); // брошенный тестом вход не держит порт
  const srv = http.createServer((req, res) => {
    const u = new URL(req.url, "http://127.0.0.1:1455");
    if (u.pathname === "/auth/callback") {
      if (u.searchParams.get("state") !== state) { res.writeHead(400).end("State mismatch"); return; }
      if (u.searchParams.get("error")) { res.writeHead(400).end("Sign-in failed: access_denied"); setTimeout(() => process.exit(1), 30); return; }
      writeFileSync(path.join(home, "auth.json"), JSON.stringify({ tokens: { access_token: "fake-access-1", refresh_token: "fake-refresh" } }));
      res.writeHead(302, { Location: "http://localhost:1455/success?id_token=fake-id" }).end();
    } else if (u.pathname === "/success") {
      res.writeHead(200).end("Signed in");
      setTimeout(() => process.exit(0), 30);
    } else res.writeHead(404).end();
  });
  srv.on("error", (e) => { process.stderr.write(`Error: ${e.message}\n`); process.exit(1); });
  srv.listen(1455, "127.0.0.1", () => {
    process.stdout.write(`Starting local login server on http://localhost:1455.\nIf your browser did not open, navigate to this URL to authenticate:\n\n` +
      `https://auth.openai.com/oauth/authorize?response_type=code&client_id=app_X&redirect_uri=http%3A%2F%2F127.0.0.1%3A1455%2Fauth%2Fcallback&code_challenge=abc&code_challenge_method=S256&state=${state}&scope=openid\n\n` +
      "On a remote or headless machine? Use `codex login --device-auth` instead.\n");
  });
} else if (args[0] === "login" && args[1] === "--with-api-key") {
  writeFileSync(path.join(home, "auth.json"), JSON.stringify({ OPENAI_API_KEY: readFileSync(0, "utf8").trim() }));
  process.exit(0);
} else if (args[0] === "exec") {
  readFileSync(0, "utf8");
  const users = path.dirname(home);
  writeFileSync(path.join(users, "EXEC_COUNT"), String(Number(existsSync(path.join(users, "EXEC_COUNT")) ? readFileSync(path.join(users, "EXEC_COUNT"), "utf8") : 0) + 1));
  if (existsSync(path.join(users, "EXEC_AUTH_LOST"))) { // как настоящий Codex, когда токены отозваны
    process.stderr.write("ERROR: unexpected status 401 Unauthorized: Your refresh token has already been used to generate a new access token. Please try signing in again.\n");
    process.exit(1);
  }
  if (existsSync(path.join(users, "EXEC_LIMIT"))) {
    process.stderr.write("ERROR: You've hit your usage limit. Upgrade to Pro or try again at 9:06 PM.\n");
    process.exit(1);
  }
  const out = args[args.indexOf("-o") + 1];
  // Ответ задан тестом — отдаём его как есть (например, разбор задач)
  if (existsSync(path.join(users, "EXEC_ANSWER"))) {
    writeFileSync(out, readFileSync(path.join(users, "EXEC_ANSWER"), "utf8"));
    process.exit(0);
  }
  const auth = JSON.parse(readFileSync(path.join(home, "auth.json"), "utf8"));
  const leaked = ["BOT_TOKEN", "DATABASE_URL", "AI_TOKENS_KEY", "WEB_SECRET"].filter((k) => process.env[k]).join(",");
  if (auth.tokens) { // Codex сам обновил токены
    auth.tokens.access_token = "fake-access-2";
    writeFileSync(path.join(home, "auth.json"), JSON.stringify(auth));
  }
  writeFileSync(out, JSON.stringify({ ok: true, leaked, lockdown: args.includes("features.shell_tool=false"), mode: auth.tokens ? "chatgpt" : "apikey" }));
  process.exit(0);
} else process.exit(2);
