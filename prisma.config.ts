import "dotenv/config";
import { defineConfig } from "prisma/config";
export default defineConfig({
  schema: "packages/db/prisma/schema.prisma",
  migrations: { path: "packages/db/prisma/migrations" },
  datasource: { url: process.env.DATABASE_URL ?? "postgresql://unconfigured@127.0.0.1:55439/socialplug_dev" },
});
