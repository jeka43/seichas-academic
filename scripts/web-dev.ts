// Локальный просмотр веб-приложения без бота (бот не запускается и не забирает апдейты у сервера)
import http from "node:http";
import { handleWeb } from "../src/web/api.js";
import { config } from "../src/config.js";
const port = Number(process.env.WEB_DEV_PORT || 8090);
http.createServer((req, res) => {
  handleWeb(req, res).then((ok) => { if (!ok) { res.writeHead(404); res.end(); } });
}).listen(port, () => console.log(`web dev: http://localhost:${port}/${config.webSecret}/`));
