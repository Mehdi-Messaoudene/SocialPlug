import "server-only";
import { cache } from "react";
import { cookies, headers } from "next/headers";
import { redirect } from "next/navigation";
import { getSession, SESSION_SECONDS } from "@socialplug/core";
export const COOKIE = "socialplug_session";
export const currentSession = cache(async () => getSession((await cookies()).get(COOKIE)?.value));
export async function requireSession() { const session = await currentSession(); if (!session) redirect("/login"); return session; }
export async function assertOrigin() {
  const h = await headers();
  const origin = h.get("origin");
  const expected = process.env.APP_ORIGIN ?? "http://127.0.0.1:3000";
  if (origin !== expected) throw new Error("Origine de la requête refusée.");
}
export async function setCookie(token: string) {
  // Les retours OAuth sont des navigations GET depuis le site du fournisseur.
  // Les mutations restent protégées par assertOrigin et l’authentification.
  (await cookies()).set(COOKIE, token, { httpOnly: true, sameSite: "lax", secure: process.env.APP_ORIGIN?.startsWith("https:") ?? false, path: "/", maxAge: SESSION_SECONDS });
}
