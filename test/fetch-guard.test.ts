// Ссылка-календарь из приложения не должна открывать внутреннюю сеть сервера.
import { describe, expect, it } from "vitest";
import { checkUrl, privateIp, safeGetText } from "../src/calendar/fetch.js";

describe("Защита загрузки чужих календарей", () => {
  it("внутренние адреса", () => {
    for (const ip of ["127.0.0.1", "10.1.2.3", "172.16.0.1", "172.31.255.255", "192.168.1.1", "169.254.169.254", "100.64.0.1", "0.0.0.0", "::1", "fd00::1", "fe80::1", "::ffff:127.0.0.1", "::ffff:7f00:1", "2001:db8::1"]) {
      expect([ip, privateIp(ip)]).toEqual([ip, true]);
    }
    for (const ip of ["8.8.8.8", "172.32.0.1", "93.184.216.34", "2a00:1450:4010:c0e::64"]) expect([ip, privateIp(ip)]).toEqual([ip, false]);
  });

  it("ссылки: только https и webcal на 443, без логина, без служебных имён", () => {
    expect(checkUrl("webcal://calendar.example.org/x.ics").href).toBe("https://calendar.example.org/x.ics");
    for (const bad of ["http://example.org/x.ics", "ftp://example.org/x", "https://localhost/x", "https://db/x", "https://x.localhost/a", "https://example.org:8080/x",
      "https://user:pass@example.org/x", "https://127.0.0.1/x", "https://[::1]/x", "https://169.254.169.254/latest/meta-data", "не ссылка"]) {
      expect(() => checkUrl(bad), bad).toThrow();
    }
  });

  it("запрос на внутренний адрес обрывается до соединения", async () => {
    await expect(safeGetText("https://127.0.0.1/x.ics")).rejects.toThrow(/внутренней сети/);
    await expect(safeGetText("https://localhost/x.ics")).rejects.toThrow(/внутренней сети/);
  });
});
