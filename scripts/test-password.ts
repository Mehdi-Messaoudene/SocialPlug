import { setPassword } from "../packages/core/src/auth";
import { getDb } from "../packages/db/src/index";
async function main() {
  const url = new URL(process.env.DATABASE_URL!);
  if (url.pathname !== "/socialplug_test" || url.hostname !== "127.0.0.1" || url.port !== "55439") throw new Error("Base de test attendue.");
  try { await setPassword("SocialPlug-Test-Only-2026"); }
  finally { await getDb().$disconnect(); }
}
void main();
