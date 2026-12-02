// Adapté de HSIPro/scripts/local-db.mjs ; cluster et port propres à SocialPlug.
import "dotenv/config";
import { spawnSync } from "node:child_process";
import { existsSync, mkdtempSync, writeFileSync, unlinkSync, rmdirSync } from "node:fs";
import { tmpdir } from "node:os";
import { join, resolve } from "node:path";
const bin = process.env.PG_BIN ?? "C:/Program Files/PostgreSQL/16/bin";
const data = resolve(".pgdata");
const url = new URL(process.env.DATABASE_URL ?? "");
if (url.hostname !== "127.0.0.1" || url.port !== "55439" || url.pathname !== "/socialplug_dev") throw new Error("Cette commande gère uniquement la base locale SocialPlug sur 127.0.0.1:55439.");
const password = decodeURIComponent(url.password);
const user = decodeURIComponent(url.username);
function run(tool, args, detached = false) {
  const result = spawnSync(join(bin, `${tool}.exe`), args, { stdio: detached ? "ignore" : "inherit", windowsHide: true, env: { ...process.env, PGPASSWORD: password } });
  if (result.error || result.status !== 0) throw new Error(`${tool} a échoué ; consulter .pgdata/server.log.`);
}
const start = () => run("pg_ctl", ["-D", data, "-o", "-p 55439 -h 127.0.0.1", "-l", join(data, "server.log"), "-w", "start"], true);
switch (process.argv[2]) {
  case "init": {
    if (existsSync(data)) { console.log("Cluster existant conservé. Utiliser start si arrêté."); break; }
    const temporary = mkdtempSync(join(tmpdir(), "socialplug-pg-"));
    const pwfile = join(temporary, "pw");
    writeFileSync(pwfile, password, { mode: 0o600 });
    try { run("initdb", ["-D", data, "-U", user, "-A", "scram-sha-256", "--pwfile", pwfile, "-E", "UTF8", "--locale=C"]); }
    finally { unlinkSync(pwfile); rmdirSync(temporary); }
    start();
    run("createdb", ["-h", "127.0.0.1", "-p", "55439", "-U", user, "socialplug_dev"]);
    console.log("Base SocialPlug créée et démarrée sur 127.0.0.1:55439."); break;
  }
  case "start": start(); break;
  case "stop": run("pg_ctl", ["-D", data, "-m", "fast", "-w", "stop"]); break;
  case "status": run("pg_ctl", ["-D", data, "status"]); break;
  default: throw new Error("Usage : pnpm db:local init|start|stop|status");
}
