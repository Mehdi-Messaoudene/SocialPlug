import { test, expect } from "@playwright/test";
import { mkdir } from "node:fs/promises";
import { tmpdir } from "node:os";
import { join } from "node:path";
const screenshots = join(tmpdir(), "socialplug-qa");
test("connexion → réglages persistants → déconnexion, desktop et mobile", async ({
  page,
  context,
}) => {
  const errors: string[] = [];
  page.on("pageerror", (error) => errors.push(error.message));
  page.on("console", (message) => {
    if (message.type() === "error") errors.push(message.text());
  });
  await mkdir(screenshots, { recursive: true });
  await page.goto("/settings");
  await expect(page).toHaveURL(/\/login$/);
  expect((await page.request.get("/api/health")).status()).toBe(401);
  await expect(page).toHaveTitle(/SocialPlug/);
  await expect(
    page.getByRole("heading", { name: "Bienvenue dans SocialPlug" }),
  ).toBeVisible();
  await page.screenshot({ path: join(screenshots, "login-desktop.png") });
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("incorrect-password");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page.locator("#login-error")).toContainText(
    "Mot de passe incorrect",
  );
  await page
    .getByLabel("Mot de passe", { exact: true })
    .fill("SocialPlug-Test-Only-2026");
  await page
    .getByRole("button", { name: "Afficher le mot de passe", exact: true })
    .click();
  await expect(page.locator("#password")).toHaveAttribute("type", "text");
  await page.getByRole("button", { name: "Se connecter", exact: true }).click();
  await expect(page).toHaveURL("/");
  await expect(
    page.getByRole("heading", {
      name: "Votre espace social, au même endroit.",
    }),
  ).toBeVisible();
  const cookie = (await context.cookies()).find(
    (c) => c.name === "socialplug_session",
  );
  expect(cookie?.httpOnly).toBe(true);
  expect(cookie?.sameSite).toBe("Lax");
  const health = await page.request.get("/api/health");
  expect(health.status()).toBe(200);
  expect(await health.json()).toMatchObject({
    database: true,
    accounts: 0,
    scheduled: 0,
  });
  await page.screenshot({
    path: join(screenshots, "home-desktop.png"),
    fullPage: true,
  });
  await page.getByRole("link", { name: "Réglages", exact: true }).click();
  await page.getByLabel("Nom de votre espace").fill("Mon espace de test");
  await page.getByLabel("Fuseau horaire").fill("Mars/Invalide");
  await page.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.locator('[data-slot="alert"]')).toContainText(
    "Fuseau horaire invalide",
  );
  await expect(page.getByLabel("Nom de votre espace")).toHaveValue(
    "Mon espace de test",
  );
  await page.getByLabel("Fuseau horaire").fill("Europe/Paris");
  await page.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByRole("status")).toHaveText(
    "Vos réglages sont enregistrés.",
  );
  await page.reload();
  await expect(page.getByLabel("Nom de votre espace")).toHaveValue(
    "Mon espace de test",
  );
  await expect(page.getByLabel("Fuseau horaire")).toHaveValue("Europe/Paris");
  await page.screenshot({
    path: join(screenshots, "settings-desktop.png"),
    fullPage: true,
  });
  await page.getByLabel("Nom de votre espace").fill("Mon espace");
  await page.getByLabel("Fuseau horaire").fill("Africa/Algiers");
  await page.getByRole("button", { name: "Enregistrer les réglages" }).click();
  await expect(page.getByRole("status")).toBeVisible();
  await page.setViewportSize({ width: 390, height: 844 });
  await page.getByRole("link", { name: "Accueil", exact: true }).click();
  await expect(
    page.getByRole("heading", { name: "Préparer votre espace" }),
  ).toBeVisible();
  expect(
    await page.evaluate(
      () => document.documentElement.scrollWidth <= innerWidth,
    ),
  ).toBe(true);
  await page.screenshot({
    path: join(screenshots, "home-mobile.png"),
    fullPage: true,
  });
  await page.getByRole("button", { name: "Se déconnecter" }).click();
  await expect(page).toHaveURL(/\/login$/);
  await page.goto("/");
  await expect(page).toHaveURL(/\/login$/);
  expect(errors).toEqual([]);
});
