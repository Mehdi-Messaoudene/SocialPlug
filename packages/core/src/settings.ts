import { z } from "zod";
import { getDb } from "../../db/src/index";
export const settingsSchema = z.object({
  name: z.string().trim().min(1).max(80),
  timezone: z
    .string()
    .max(80)
    .refine((value) => {
      try {
        new Intl.DateTimeFormat("fr", { timeZone: value });
        return true;
      } catch {
        return false;
      }
    }, "Fuseau horaire invalide."),
});
export async function getSettings() {
  const db = getDb();
  const [profile, timezone] = await Promise.all([
    db.profile.findUnique({ where: { id: "default" } }),
    db.setting.findUnique({ where: { key: "timezone" } }),
  ]);
  return {
    name: profile?.name ?? "Mon espace",
    timezone:
      typeof timezone?.value === "string" ? timezone.value : "Africa/Algiers",
  };
}
export async function updateSettings(input: unknown) {
  const { name, timezone } = settingsSchema.parse(input);
  const db = getDb();
  await db.$transaction([
    db.profile.update({ where: { id: "default" }, data: { name } }),
    db.setting.upsert({
      where: { key: "timezone" },
      create: { key: "timezone", value: timezone },
      update: { value: timezone },
    }),
  ]);
}
