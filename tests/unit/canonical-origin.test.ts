import { afterEach, describe, expect, it, vi } from "vitest";
import { createRequire } from "node:module";
import { middleware } from "../../apps/web/src/middleware";

const webRequire = createRequire(new URL("../../apps/web/package.json", import.meta.url));
const { NextRequest } = webRequire("next/server");
const origin = "https://socialplug.fleetoradz.com";
function visit(url: string, method = "GET") {
  return middleware(new NextRequest(url, { method, headers: { host: new URL(url).host } }));
}
afterEach(() => vi.unstubAllEnvs());

describe("adresse HTTPS canonique", () => {
  it("redirige les anciennes pages en conservant le chemin et la recherche", () => {
    vi.stubEnv("APP_ORIGIN", origin);
    const response = visit("http://127.0.0.1:3000/settings?connection=success");
    expect(response.status).toBe(307);
    expect(response.headers.get("location")).toBe(`${origin}/settings?connection=success`);
    expect(visit("http://localhost:3000/calendar", "HEAD").headers.get("location")).toBe(`${origin}/calendar`);
  });
  it("ne boucle pas sur HTTPS et conserve l'installation HTTP seule", () => {
    vi.stubEnv("APP_ORIGIN", origin);
    expect(visit(`${origin}/settings`).headers.get("location")).toBeNull();
    vi.stubEnv("APP_ORIGIN", "http://127.0.0.1:3000");
    expect(visit("http://127.0.0.1:3000/settings").headers.get("location")).toBeNull();
  });
  it("préserve MCP, les API, les ressources et le contrôle d'origine des mutations", () => {
    vi.stubEnv("APP_ORIGIN", origin);
    for (const path of ["/api", "/api/mcp", "/api/integrations", "/_next/static/chunk.js"]) {
      expect(visit(`http://127.0.0.1:3000${path}`).headers.get("location")).toBeNull();
    }
    expect(visit("http://127.0.0.1:3000/settings", "POST").headers.get("location")).toBeNull();
  });
});
