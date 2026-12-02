import { randomBytes } from "node:crypto";
import { mkdir, writeFile, unlink } from "node:fs/promises";
import { createInterface } from "node:readline";
import { Writable } from "node:stream";
import { getDb } from "../packages/db/src/index";
import { setPassword } from "../packages/core/src/auth";
async function readHidden() {
  process.stdout.write("Nouveau mot de passe (12 caractères minimum, saisie masquée) : ");
  const mute = new Writable({ write(_chunk, _encoding, done) { done(); } });
  const rl = createInterface({ input: process.stdin, output: mute, terminal: true });
  return new Promise<string>(resolve => rl.question("", answer => { rl.close(); process.stdout.write("\n"); resolve(answer); }));
}
async function main() { try {
  const generated = process.argv.includes("--generate");
  const password = generated ? randomBytes(18).toString("base64url") : await readHidden();
  await setPassword(password);
  if (generated) {
    await mkdir(".local", { recursive: true });
    await writeFile(".local/initial-password.txt", password, { mode: 0o600 });
    console.log("Mot de passe aléatoire enregistré dans .local/initial-password.txt (local, ignoré par Git).");
  } else { await unlink(".local/initial-password.txt").catch(() => undefined); console.log("Mot de passe changé. Toutes les sessions ont été révoquées."); }
} finally { await getDb().$disconnect(); } }
void main().catch(() => { console.error("Impossible de changer le mot de passe : vérifier la base et la longueur (12 caractères / 72 octets). "); process.exitCode = 1; });
