import { defineConfig } from "vitest/config";

export default defineConfig({
  test: {
    // Тесты никогда не трогают боевую базу, настоящего бота и платные API
    env: {
      DATABASE_URL: process.env.ACADEMIC_TEST_DATABASE_URL || "postgresql://evgeny@localhost:5432/dispatcher_test",
      BOT_TOKEN: "123456:TEST",
      OWNER_ID: "111",
      TZ_NAME: "Europe/Istanbul",
      ANTHROPIC_API_KEY: "",
      OPENAI_API_KEY: "",
      DB_DEFAULT_USER: "1", // старые тесты работают как владелец; тесты изоляции включают строгий режим сами
      WEBHOOK_URL: "",
    },
    fileParallelism: false,
    testTimeout: 20000,
  },
});
