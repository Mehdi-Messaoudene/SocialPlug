import { getDb } from "./index";
import { platforms, pollingDefaults } from "../../shared/src/index";
const db = getDb();
try {
  await db.$transaction(async tx => {
    await tx.profile.upsert({ where: { id: "default" }, create: { id: "default", name: "Mon espace", isDefault: true }, update: {} });
    for (const [key, value] of Object.entries({ timezone: "Africa/Algiers", locale: "fr" })) {
      await tx.setting.upsert({ where: { key }, create: { key, value }, update: {} });
    }
    await tx.loginGuard.upsert({ where: { id: "owner" }, create: { id: "owner" }, update: {} });
    for (const platform of platforms) for (const [task, intervalMinutes] of Object.entries(pollingDefaults)) {
      await tx.pollingConfig.upsert({ where: { platform_task: { platform, task } }, create: { platform, task, intervalMinutes, enabled: false }, update: {} });
    }
  });
  console.log("Profil et réglages initialisés. Polling désactivé jusqu’aux adaptateurs.");
} finally { await db.$disconnect(); }
