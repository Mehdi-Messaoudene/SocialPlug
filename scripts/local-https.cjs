// HTTPS personnel : aucune écoute sur le réseau local ou Internet.
const fs = require("node:fs");
const path = require("node:path");
const http = require("node:http");
const https = require("node:https");
const tls = require("node:tls");
const { X509Certificate } = require("node:crypto");

const ROOT = path.resolve(__dirname, "..");
const HOSTNAME = "socialplug.fleetoradz.com";

function readNetworkConfig(root = ROOT) {
  const file = path.join(root, ".local/network.json");
  if (!fs.existsSync(file)) return null;
  const config = JSON.parse(fs.readFileSync(file, "utf8").replace(/^\uFEFF/, ""));
  if (config.hostname !== HOSTNAME || config.mode !== "local-https") {
    throw new Error("Configuration HTTPS locale invalide.");
  }
  const upstreamPort = config.upstreamPort ?? 3000;
  if (!Number.isInteger(upstreamPort) || upstreamPort < 1024 || upstreamPort > 65535) {
    throw new Error("Port HTTP interne invalide (1024 à 65535).");
  }
  return { hostname: HOSTNAME, origin: `https://${HOSTNAME}`, upstreamPort };
}

function validateCertificate(cert, key, hostname = HOSTNAME, now = Date.now()) {
  const leaf = new X509Certificate(cert);
  if (!leaf.checkHost(hostname) || Date.parse(leaf.validFrom) > now || Date.parse(leaf.validTo) <= now) {
    throw new Error("Certificat absent, expiré ou incompatible avec le sous-domaine.");
  }
  // Vérifie notamment la correspondance entre certificat et clé privée.
  tls.createSecureContext({ cert, key, minVersion: "TLSv1.2" });
  return { expiresAt: new Date(leaf.validTo).toISOString(), fingerprint: leaf.fingerprint256 };
}

function loadCertificate(root = ROOT) {
  const directory = path.join(root, ".local/tls");
  const cert = fs.readFileSync(path.join(directory, "fullchain.pem"));
  const key = fs.readFileSync(path.join(directory, "private.key.pem"));
  return { cert, key, ...validateCertificate(cert, key) };
}

function cleanHeaders(headers) {
  const blocked = new Set(["connection", "keep-alive", "proxy-authenticate", "proxy-authorization", "te", "trailer", "transfer-encoding", "upgrade"]);
  for (const token of String(headers.connection || "").split(",")) blocked.add(token.trim().toLowerCase());
  return Object.fromEntries(Object.entries(headers).filter(([name]) => !blocked.has(name.toLowerCase())));
}

function createLocalHttpsServer({ cert, key, hostname = HOSTNAME, upstreamPort = 3000 }) {
  const server = https.createServer({ cert, key, minVersion: "TLSv1.2" }, (request, response) => {
    if (request.headers.host !== hostname && request.headers.host !== `${hostname}:443`) {
      response.writeHead(421, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("Nom d’hôte refusé.");
      return;
    }
    if (!request.url?.startsWith("/") || request.url.startsWith("//")) {
      response.writeHead(400).end();
      return;
    }
    const upstream = http.request({
      hostname: "127.0.0.1", port: upstreamPort, method: request.method, path: request.url,
      headers: { ...cleanHeaders(request.headers), host: hostname, "x-forwarded-host": hostname, "x-forwarded-proto": "https", "x-forwarded-for": "127.0.0.1" },
    }, (incoming) => {
      response.writeHead(incoming.statusCode || 502, cleanHeaders(incoming.headers));
      incoming.on("error", () => response.destroy());
      incoming.pipe(response);
    });
    upstream.setTimeout(300_000, () => upstream.destroy());
    upstream.on("error", () => {
      if (!response.headersSent) response.writeHead(502, { "Content-Type": "text/plain; charset=utf-8" });
      response.end("SocialPlug démarre ou est temporairement indisponible.");
    });
    request.on("aborted", () => upstream.destroy());
    response.on("close", () => { if (!response.writableFinished) upstream.destroy(); });
    request.pipe(upstream);
  });
  server.requestTimeout = 300_000;
  server.headersTimeout = 60_000;
  return server;
}

function start() {
  const config = readNetworkConfig();
  if (!config) throw new Error("HTTPS local non configuré.");
  let certificate = loadCertificate();
  const server = createLocalHttpsServer({ ...certificate, hostname: config.hostname, upstreamPort: config.upstreamPort });
  function checkCertificate() {
    try {
      const next = loadCertificate();
      if (next.fingerprint !== certificate.fingerprint) {
        server.setSecureContext({ cert: next.cert, key: next.key, minVersion: "TLSv1.2" });
        certificate = next;
      }
      const days = Math.ceil((Date.parse(certificate.expiresAt) - Date.now()) / 86_400_000);
      if (days <= 14) {
        const message = `Certificat HTTPS SocialPlug : ${days} jours restants. Télécharger le nouveau bundle Porkbun et exécuter scripts/import-local-certificate.ps1.`;
        console.warn(message);
        if (process.platform === "win32" && process.env.WINDOWS_NOTIFICATIONS !== "false") {
          require("node-notifier").notify({ title: "SocialPlug — certificat HTTPS", message }, () => {});
        }
      }
    } catch { console.error("Le certificat HTTPS local doit être remplacé. Consulter Docs/HTTPS-LOCAL.md."); }
  }
  server.listen(443, "127.0.0.1", () => {
    console.log(`SocialPlug HTTPS : ${config.origin} ; certificat valable jusqu’au ${certificate.expiresAt}`);
    checkCertificate();
  });
  server.on("error", () => { console.error("Démarrage HTTPS impossible : vérifier le port local 443 et le certificat."); process.exitCode = 1; });
  const interval = setInterval(checkCertificate, 24 * 60 * 60 * 1000);
  interval.unref();
  for (const signal of ["SIGINT", "SIGTERM"]) process.on(signal, () => { clearInterval(interval); server.close(); });
}

module.exports = { HOSTNAME, readNetworkConfig, validateCertificate, loadCertificate, cleanHeaders, createLocalHttpsServer };
if (require.main === module) {
  try { start(); } catch { console.error("Configuration HTTPS incomplète. Consulter Docs/HTTPS-LOCAL.md."); process.exitCode = 1; }
}
