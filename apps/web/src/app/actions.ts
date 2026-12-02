"use server";
import { cookies } from "next/headers";
import { redirect } from "next/navigation";
import { revalidatePath } from "next/cache";
import {
  login,
  logout,
  updateSettings,
  settingsSchema,
  setPassword,
  passwordSchema,
} from "@socialplug/core";
import { getDb } from "@socialplug/db";
import { compare } from "bcryptjs";
import { assertOrigin, requireSession, setCookie, COOKIE } from "@/lib/session";
export type FormState = { error?: string; success?: string };
export async function themeChangeAction(theme: "light" | "dark") {
  await assertOrigin();
  await requireSession();
  if (!["light", "dark"].includes(theme)) throw new Error("Thème invalide");
  (await cookies()).set("socialplug_theme", theme, {
    httpOnly: false,
    sameSite: "strict",
    path: "/",
    maxAge: 365 * 86400,
  });
  revalidatePath("/", "layout");
}
export async function loginAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  await assertOrigin();
  let result;
  try {
    result = await login(String(form.get("password") ?? ""));
  } catch {
    return {
      error:
        "La base de données est indisponible. Vérifiez le démarrage local.",
    };
  }
  if (!result.ok)
    return {
      error:
        result.reason === "LOCKED"
          ? "Trop de tentatives. Réessayez dans 15 minutes."
          : result.reason === "UNCONFIGURED"
            ? "Définissez votre mot de passe avec pnpm password."
            : "Mot de passe incorrect.",
    };
  await setCookie(result.token);
  redirect("/");
}
export async function logoutAction() {
  await assertOrigin();
  await logout((await cookies()).get(COOKIE)?.value);
  (await cookies()).delete(COOKIE);
  redirect("/login");
}
export async function settingsAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  await assertOrigin();
  await requireSession();
  const parsed = settingsSchema.safeParse({
    name: form.get("name"),
    timezone: form.get("timezone"),
  });
  if (!parsed.success)
    return { error: parsed.error.issues[0]?.message ?? "Réglages invalides." };
  await updateSettings(parsed.data);
  revalidatePath("/", "layout");
  return { success: "Vos réglages sont enregistrés." };
}
export async function passwordChangeAction(
  _previous: FormState,
  form: FormData,
): Promise<FormState> {
  await assertOrigin();
  await requireSession();
  const current = String(form.get("current") ?? "");
  const parsed = passwordSchema.safeParse(form.get("password"));
  if (!parsed.success) return { error: parsed.error.issues[0]?.message };
  const setting = await getDb().setting.findUnique({
    where: { key: "passwordHash" },
  });
  if (
    typeof setting?.value !== "string" ||
    !(await compare(current, setting.value))
  )
    return { error: "Mot de passe actuel incorrect." };
  await setPassword(parsed.data);
  (await cookies()).delete(COOKIE);
  redirect("/login");
}
