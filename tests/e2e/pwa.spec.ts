import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";

test("bouton PWA : refus puis installation confirmée, dialogue natif simulé", async ({
  page,
}) => {
  await page.goto("/login");
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("SocialPlug-Test-Only-2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/settings#install-app");
  const section = page.locator("#install-app");
  for (const outcome of ["dismissed", "accepted"] as const) {
    await page.evaluate((outcome) => {
      const event = new Event("beforeinstallprompt", { cancelable: true });
      Object.assign(event, {
        prompt: async () => {
          document.documentElement.dataset.installPrompt = outcome;
          if (outcome === "accepted")
            window.dispatchEvent(new Event("appinstalled"));
        },
        userChoice: Promise.resolve({ outcome }),
      });
      window.dispatchEvent(event);
    }, outcome);
    await section
      .getByRole("button", { name: "Installer l’application", exact: true })
      .click();
    await expect(page.locator("html")).toHaveAttribute(
      "data-install-prompt",
      outcome,
    );
    await expect(
      section.getByRole("button", {
        name: "Installer l’application",
        exact: true,
      }),
    ).toHaveCount(0);
    if (outcome === "dismissed")
      await expect(section).toContainText("Utilise le bouton d’installation");
    else
      await expect(section.getByRole("status")).toHaveText(
        "SocialPlug est disponible en application.",
      );
  }
});

test("PWA installable : manifeste, icônes, cache public et reprise après indisponibilité", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  const screenshots = join(tmpdir(), "socialplug-qa");
  await mkdir(screenshots, { recursive: true });
  await page.goto("/login");
  await expect(page).toHaveTitle(/SocialPlug/);
  await expect(
    page.locator('link[rel="icon"][href="/favicon.ico"]'),
  ).toHaveCount(1);
  await expect(page.locator('link[rel="apple-touch-icon"]')).toHaveAttribute(
    "href",
    "/icons/apple-touch-icon.png",
  );
  const manifest = await (
    await page.request.get("/manifest.webmanifest")
  ).json();
  expect(manifest).toMatchObject({
    name: "SocialPlug",
    start_url: "/",
    scope: "/",
    display: "standalone",
  });
  for (const icon of manifest.icons) {
    const response = await page.request.get(icon.src);
    expect(response.ok()).toBe(true);
    expect(response.headers()["content-type"]).toContain("image/png");
    const bytes = await response.body();
    expect(`${bytes.readUInt32BE(16)}x${bytes.readUInt32BE(20)}`).toBe(
      icon.sizes,
    );
  }
  const worker = await page.request.get("/sw.js");
  expect(worker.headers()["service-worker-allowed"]).toBe("/");
  expect(worker.headers()["cache-control"]).toContain("no-store");
  await page.evaluate(async () => {
    await navigator.serviceWorker.ready;
  });
  await expect
    .poll(() =>
      page.evaluate(() => Boolean(navigator.serviceWorker.controller)),
    )
    .toBe(true);
  const cdp = await context.newCDPSession(page);
  const appManifest = await cdp.send("Page.getAppManifest");
  expect(appManifest.errors).toEqual([]);
  const installability = await cdp.send("Page.getInstallabilityErrors");
  expect(installability.installabilityErrors).toEqual([]);

  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("SocialPlug-Test-Only-2026");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");
  await page.goto("/settings#install-app");
  await expect(
    page.getByRole("heading", { name: "Installer SocialPlug", exact: true }),
  ).toBeVisible();
  const section = page.locator("#install-app");
  await expect(section).toContainText("Le serveur local doit fonctionner");
  await section.screenshot({
    path: join(screenshots, "pwa-settings-desktop.png"),
  });
  await page.setViewportSize({ width: 390, height: 844 });
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await section.screenshot({
    path: join(screenshots, "pwa-settings-mobile.png"),
  });
  const health = await page.evaluate(
    async () => (await fetch("/api/health")).status,
  );
  expect(health).toBe(200);
  const cached = await page.evaluate(async () => {
    const keys = (await caches.keys()).filter((key) =>
      key.startsWith("socialplug-pwa-static-"),
    );
    return (
      await Promise.all(
        keys.map(async (key) =>
          (await (await caches.open(key)).keys()).map(
            (request) => new URL(request.url).pathname,
          ),
        ),
      )
    ).flat();
  });
  expect(cached).toContain("/offline.html");
  expect(
    cached.every(
      (path) =>
        path === "/offline.html" ||
        path === "/favicon.ico" ||
        path.startsWith("/icons/"),
    ),
  ).toBe(true);
  await context.setOffline(true);
  await page.goto("/settings");
  await expect(
    page.getByRole("heading", { name: "SocialPlug est indisponible" }),
  ).toBeVisible();
  await expect(page.getByRole("link", { name: "Réessayer" })).toBeVisible();
  expect(
    await page.evaluate(async () => {
      try {
        await fetch("/api/health");
        return "unexpected-response";
      } catch {
        return "network-error";
      }
    }),
  ).toBe("network-error");
  await page.screenshot({
    path: join(screenshots, "pwa-offline-mobile.png"),
    fullPage: true,
  });
  await context.setOffline(false);
  await page.getByRole("link", { name: "Réessayer" }).click();
  await expect(
    page.getByRole("heading", {
      name: "Votre espace social, au même endroit.",
    }),
  ).toBeVisible();
  expect(errors).toEqual([]);
});
