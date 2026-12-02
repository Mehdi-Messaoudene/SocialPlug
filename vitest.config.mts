import { defineConfig } from "vitest/config";
import { config } from "dotenv";
config({ quiet: true });
const local = new URL(process.env.DATABASE_URL!);
local.pathname = "/socialplug_test";
process.env.DATABASE_URL = local.toString();
process.env.WINDOWS_NOTIFICATIONS="false";
if (local.hostname !== "127.0.0.1" || local.port !== "55439") throw new Error("Tests autorisés uniquement sur le cluster local SocialPlug.");
export default defineConfig({ test: { setupFiles: ["tests/setup.ts"], include: ["tests/unit/**/*.test.ts", "tests/integration/**/*.test.ts"], fileParallelism: false, testTimeout: 30_000, hookTimeout: 30_000 } });
