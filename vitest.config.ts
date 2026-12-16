import { defineConfig } from "vitest/config";
import { playwright } from "@vitest/browser-playwright";

export default defineConfig({
  test: {
    projects: [
      {
        test: {
          name: "core",
          include: ["test/**/*.test.ts"],
          exclude: ["test/**/*.browser.test.ts"],
          env: { FOG_HTTP: "replay" },
        },
      },
      {
        test: {
          name: "renderer",
          include: ["test/**/*.browser.test.ts"],
          testTimeout: 20000,
          browser: {
            enabled: true,
            headless: true,
            provider: playwright({ launchOptions: { args: ["--enable-unsafe-swiftshader"] } }),
            instances: [{ browser: "chromium", viewport: { width: 960, height: 720 } }],
          },
        },
      },
    ],
  },
});
