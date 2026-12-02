import { randomBytes } from "node:crypto";
import { existsSync, writeFileSync, mkdirSync } from "node:fs";
if (existsSync(".env")) { console.log(".env existe : conservé."); process.exit(0); }
const password = randomBytes(24).toString("hex");
writeFileSync(".env", `DATABASE_URL=postgresql://socialplug:${password}@127.0.0.1:55439/socialplug_dev\nTOKEN_ENC_KEY=${randomBytes(32).toString("hex")}\nMCP_TOKEN=${randomBytes(32).toString("base64url")}\nDASHBOARD_SESSION_SECRET=${randomBytes(32).toString("hex")}\nAPP_ORIGIN=http://127.0.0.1:3000\nMEDIA_ARCHIVE_DIR=./.local/media\nBACKUP_DIR=./.local/backups\n`, { flag: "wx", mode: 0o600 });
mkdirSync(".local/media", { recursive: true });
mkdirSync(".local/backups", { recursive: true });
console.log("Configuration locale créée. Aucun secret affiché. Configurez le mot de passe avec pnpm password.");
