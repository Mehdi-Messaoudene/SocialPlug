const fs = require("node:fs");
const path = require("node:path");
const { X509Certificate, createPrivateKey, createPublicKey } = require("node:crypto");
const { HOSTNAME, validateCertificate } = require("./local-https.cjs");

function importCertificate(directory, root = path.resolve(__dirname, "..")) {
  const certificates = new Map();
  const keys = [];
  for (const item of fs.readdirSync(directory, { withFileTypes: true })) {
    if (!item.isFile() || !item.name.endsWith(".pem")) continue;
    const file = path.join(directory, item.name);
    if (fs.statSync(file).size > 128 * 1024) throw new Error("Fichier PEM trop volumineux.");
    const content = fs.readFileSync(file, "utf8");
    for (const pem of content.match(/-----BEGIN CERTIFICATE-----[\s\S]*?-----END CERTIFICATE-----/g) || []) {
      const parsed = new X509Certificate(pem);
      certificates.set(parsed.fingerprint256, { parsed, pem });
    }
    for (const pem of content.match(/-----BEGIN (?:EC |RSA )?PRIVATE KEY-----[\s\S]*?-----END (?:EC |RSA )?PRIVATE KEY-----/g) || []) keys.push(pem);
  }
  const leaf = [...certificates.values()].find(({ parsed }) => !parsed.ca && parsed.checkHost(HOSTNAME));
  if (!leaf) throw new Error("Le bundle ne couvre pas le sous-domaine SocialPlug.");
  const publicKey = leaf.parsed.publicKey.export({ type: "spki", format: "der" });
  const key = keys.find(pem => createPublicKey(createPrivateKey(pem)).export({ type: "spki", format: "der" }).equals(publicKey));
  if (!key) throw new Error("Aucune clé privée correspondante.");
  const chain = [leaf];
  while (chain.length <= certificates.size) {
    const last = chain.at(-1).parsed;
    const issuer = [...certificates.values()].find(item => !chain.includes(item) && last.checkIssued(item.parsed) && last.verify(item.parsed.publicKey));
    if (!issuer) break;
    chain.push(issuer);
  }
  const cert = chain.map(item => item.pem).join("\n") + "\n";
  const status = validateCertificate(cert, key);
  const target = path.join(root, ".local/tls");
  fs.mkdirSync(target, { recursive: true, mode: 0o700 });
  // Tous les contrôles précèdent le remplacement des fichiers actifs.
  fs.writeFileSync(path.join(target, "fullchain.pem.new"), cert, { mode: 0o600 });
  fs.writeFileSync(path.join(target, "private.key.pem.new"), key + "\n", { mode: 0o600 });
  fs.renameSync(path.join(target, "fullchain.pem.new"), path.join(target, "fullchain.pem"));
  fs.renameSync(path.join(target, "private.key.pem.new"), path.join(target, "private.key.pem"));
  return { hostname: HOSTNAME, expiresAt: status.expiresAt };
}
module.exports = { importCertificate };
if (require.main === module) {
  try { console.log(JSON.stringify(importCertificate(path.resolve(process.argv[2])))); }
  catch { console.error("Import refusé : vérifier le certificat, sa validité et la clé du bundle Porkbun."); process.exitCode = 1; }
}
