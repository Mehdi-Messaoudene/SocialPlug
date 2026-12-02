import { defineConfig } from "@playwright/test";
import { config } from "dotenv";
config({ quiet: true });
const url = new URL(process.env.DATABASE_URL!);
if (url.hostname !== "127.0.0.1" || url.port !== "55439") throw new Error("Recette limitée au cluster local.");
url.pathname = "/socialplug_test";
export default defineConfig({
  testDir: "tests/e2e", workers: 1, retries: 0,
  use: { baseURL: "http://127.0.0.1:3017", browserName: "chromium", viewport: { width: 1440, height: 900 }, trace: "retain-on-failure" },
  webServer: {
    command: "node apps/web/node_modules/next/dist/bin/next start apps/web --hostname 127.0.0.1 --port 3017",
    url: "http://127.0.0.1:3017/login", reuseExistingServer: false, timeout: 60_000,
    env: { DATABASE_URL: url.toString(), APP_ORIGIN: "http://127.0.0.1:3017", NEXT_TELEMETRY_DISABLED: "1" }
  }
});
