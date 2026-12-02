import { test, expect } from "@playwright/test";
import { createServer } from "node:http";
import type { AddressInfo } from "node:net";

test("retour OAuth depuis un autre site : session conservée et refus expliqué sans données du fournisseur", async ({ page, baseURL }) => {
  await page.goto("/login");
  await page.getByLabel("Mot de passe", { exact: true }).fill("SocialPlug-Test-Only-2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");

  const callback = new URL("/oauth/callback/instagram", baseURL);
  callback.searchParams.set("error", "access_denied");
  callback.searchParams.set("error_description", "provider-private-fixture");
  const provider = createServer((_request, response) => {
    response.writeHead(200, { "Content-Type": "text/html; charset=utf-8" });
    response.end(`<a href="${callback.href.replaceAll("&", "&amp;")}">Revenir dans SocialPlug</a>`);
  });
  await new Promise<void>(resolve => provider.listen(0, "127.0.0.1", resolve));
  try {
    // localhost et 127.0.0.1 sont des sites distincts pour SameSite.
    await page.goto(`http://localhost:${(provider.address() as AddressInfo).port}`);
    await page.getByRole("link", { name: "Revenir dans SocialPlug" }).click();
    await expect(page).toHaveURL(/\/settings\?connection=failed/);
    await expect(page.getByRole("heading", { name: "Réglages", exact: true })).toBeVisible();
    await expect(page.locator('[data-slot="alert"]')).toContainText("L’autorisation a été annulée ou refusée");
    expect(page.url()).not.toContain("provider-private-fixture");
    expect(await page.content()).not.toContain("provider-private-fixture");
    expect((await page.request.get("/api/health")).status()).toBe(200);
    expect((await page.request.post("/api/operations", {
      headers: { Origin: "https://other-site.example" },
      data: { operation: "get_connect_url", input: { platform: "INSTAGRAM" } },
    })).status()).toBe(400);
  } finally {
    await new Promise<void>(resolve => provider.close(() => resolve()));
  }
});
