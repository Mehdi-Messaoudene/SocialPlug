import "dotenv/config";
import pg from "pg";
import { spawnSync } from "node:child_process";
const url = new URL(process.env.DATABASE_URL);
if (url.hostname !== "127.0.0.1" || url.port !== "55439") throw new Error("La préparation de tests est limitée au cluster local 55439.");
const client = new pg.Client({ connectionString: url.toString() });
await client.connect();
try {
  if (!(await client.query("SELECT 1 FROM pg_database WHERE datname = 'socialplug_test'")).rowCount) await client.query('CREATE DATABASE "socialplug_test"');
} finally { await client.end(); }
url.pathname = "/socialplug_test";
const run = (args) => {
  const result = spawnSync(process.execPath, args, { env: { ...process.env, DATABASE_URL: url.toString() }, stdio: "inherit", windowsHide: true });
  if (result.status !== 0) process.exit(result.status ?? 1);
};
run(["node_modules/prisma/build/index.js", "migrate", "deploy"]);
run(["--import", "tsx", "packages/db/src/seed.ts"]);
run(["--import", "tsx", "scripts/test-password.ts"]);
