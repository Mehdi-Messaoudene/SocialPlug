import { afterAll, beforeAll, describe, expect, it } from "vitest";
import { createRequire } from "node:module";
import { mkdtempSync, readFileSync, writeFileSync, mkdirSync, rmSync, existsSync } from "node:fs";
import { tmpdir } from "node:os";
import { join } from "node:path";
import { execFileSync } from "node:child_process";
import { createServer } from "node:http";
import { request } from "node:https";
import type { AddressInfo } from "node:net";

const require = createRequire(import.meta.url);
const { HOSTNAME, validateCertificate, readNetworkConfig, createLocalHttpsServer } = require("../../scripts/local-https.cjs");
const { importCertificate } = require("../../scripts/import-local-certificate.cjs");
const root = mkdtempSync(join(tmpdir(), "socialplug-https-test-"));
let cert: Buffer;
let key: Buffer;
beforeAll(() => {
  const bundled = "C:/Program Files/Git/usr/bin/openssl.exe";
  const openssl = process.env.OPENSSL_PATH || (existsSync(bundled) ? bundled : "openssl");
  execFileSync(openssl, ["req", "-x509", "-newkey", "rsa:2048", "-nodes", "-days", "2", "-subj", `/CN=${HOSTNAME}`, "-addext", `subjectAltName=DNS:${HOSTNAME}`, "-addext", "basicConstraints=critical,CA:FALSE", "-keyout", join(root, "key.pem"), "-out", join(root, "cert.pem")], { stdio: "ignore", windowsHide: true });
  cert = readFileSync(join(root, "cert.pem"));
  key = readFileSync(join(root, "key.pem"));
});
afterAll(() => rmSync(root, { recursive: true, force: true }));

describe("HTTPS local", () => {
  it("refuse un certificat expiré ou couvrant un autre nom", () => {
    expect(validateCertificate(cert, key).expiresAt).toBeTruthy();
    expect(() => validateCertificate(cert, key, "other.example.com")).toThrow();
    expect(() => validateCertificate(cert, key, HOSTNAME, Date.now() + 10 * 86_400_000)).toThrow();
  });
  it("ne configure HTTPS que pour le sous-domaine autorisé", () => {
    const configRoot = join(root, "config");
    mkdirSync(join(configRoot, ".local"), { recursive: true });
    expect(readNetworkConfig(configRoot)).toBeNull();
    writeFileSync(join(configRoot, ".local/network.json"), JSON.stringify({ mode: "local-https", hostname: HOSTNAME }));
    expect(readNetworkConfig(configRoot).origin).toBe(`https://${HOSTNAME}`);
    expect(readNetworkConfig(configRoot).upstreamPort).toBe(3000);
    writeFileSync(join(configRoot, ".local/network.json"), JSON.stringify({ mode: "local-https", hostname: "fleetoradz.com" }));
    expect(() => readNetworkConfig(configRoot)).toThrow();
  });
  it("partage le port interne configuré et refuse les ports invalides", () => {
    const configRoot = join(root, "ports");
    mkdirSync(join(configRoot, ".local"), { recursive: true });
    const setPort = (upstreamPort: unknown) => writeFileSync(join(configRoot, ".local/network.json"), JSON.stringify({ mode: "local-https", hostname: HOSTNAME, upstreamPort }));
    setPort(3018);
    expect(readNetworkConfig(configRoot).upstreamPort).toBe(3018);
    const ecosystem = require("../../ecosystem.config.cjs");
    const active = readNetworkConfig(join(import.meta.dirname, "../.."));
    expect(ecosystem.apps.find((app: { name: string }) => app.name === "socialplug-web").args).toBe(`start --hostname 127.0.0.1 --port ${active?.upstreamPort ?? 3000}`);
    for (const port of [443, 0, -1, 65536, 3018.5, "3018"]) {
      setPort(port);
      expect(() => readNetworkConfig(configRoot)).toThrow();
    }
  });
  it("importe une paire vérifiée et préserve le certificat actif si le bundle est invalide", () => {
    const bundle = join(root, "bundle");
    mkdirSync(bundle);
    writeFileSync(join(bundle, "leaf.pem"), cert);
    writeFileSync(join(bundle, "private.pem"), key);
    expect(importCertificate(bundle, root).hostname).toBe(HOSTNAME);
    const active = readFileSync(join(root, ".local/tls/fullchain.pem"));
    writeFileSync(join(bundle, "private.pem"), "pas une clé privée");
    expect(() => importCertificate(bundle, root)).toThrow();
    expect(readFileSync(join(root, ".local/tls/fullchain.pem"))).toEqual(active);
  });
  it("transmet le corps et les cookies, neutralise les en-têtes de proxy falsifiés et refuse un autre Host", async () => {
    const received: { headers?: Record<string, unknown>; body?: string } = {};
    const upstream = createServer((req, res) => {
      received.headers = req.headers;
      let body = "";
      req.on("data", chunk => { body += chunk; });
      req.on("end", () => {
        received.body = body;
        res.writeHead(201, { "set-cookie": ["session=fixture; Secure; HttpOnly", "second=fixture"], "content-type": "text/plain" });
        res.write("stream-");
        res.end("ok");
      });
    });
    await new Promise<void>(resolve => upstream.listen(0, "127.0.0.1", resolve));
    const proxy = createLocalHttpsServer({ cert, key, upstreamPort: (upstream.address() as AddressInfo).port });
    await new Promise<void>(resolve => proxy.listen(0, "127.0.0.1", resolve));
    const send = (host: string) => new Promise<{ status: number; body: string; cookies: string[] | undefined }>((resolve, reject) => {
      const req = request({ hostname: "127.0.0.1", port: (proxy.address() as AddressInfo).port, servername: HOSTNAME, ca: cert, method: "POST", path: "/callback?state=fixture", headers: { host, "x-forwarded-proto": "http", "x-forwarded-for": "attacker", connection: "close, x-remove-me", "x-remove-me": "fixture" } }, res => {
        let body = "";
        res.on("data", chunk => { body += chunk; });
        res.on("end", () => resolve({ status: res.statusCode!, body, cookies: res.headers["set-cookie"] }));
      });
      req.on("error", reject);
      req.end("contenu UTF-8 : été");
    });
    try {
      const response = await send(HOSTNAME);
      expect(response).toMatchObject({ status: 201, body: "stream-ok" });
      expect(response.cookies).toHaveLength(2);
      expect(received.body).toBe("contenu UTF-8 : été");
      expect(received.headers).toMatchObject({ host: HOSTNAME, "x-forwarded-proto": "https", "x-forwarded-for": "127.0.0.1" });
      expect(received.headers?.["x-remove-me"]).toBeUndefined();
      expect((await send("fleetoradz.com")).status).toBe(421);
    } finally {
      await new Promise<void>(resolve => proxy.close(() => resolve()));
      await new Promise<void>(resolve => upstream.close(() => resolve()));
    }
  });
});
