import { createHash } from "node:crypto";
import { getDb } from "../../db/src/index";
import { credentials } from "./accounts";

const dayMs = 86_400_000;
const expiryWindowMs = 7 * dayMs;
const maintenanceKey = "accounts:last-expiry-check";
const platformNames: Record<string, string> = {
  FACEBOOK: "Facebook",
  INSTAGRAM: "Instagram",
  YOUTUBE: "YouTube",
  LINKEDIN: "LinkedIn",
  THREADS: "Threads",
  TIKTOK: "TikTok",
  BLUESKY: "Bluesky",
  TELEGRAM: "Telegram",
  WHATSAPP: "WhatsApp",
};

/** Persistent daily claim, including across restarts and concurrent worker ticks. */
export async function maintainAccountConnections() {
  const db = getDb();
  const now = new Date();
  const claimed = await db.$transaction(async (tx) => {
    await tx.$executeRaw`SELECT pg_advisory_xact_lock(193674839, 1)`;
    const previous = await tx.setting.findUnique({
      where: { key: maintenanceKey },
    });
    if (
      typeof previous?.value === "string" &&
      new Date(previous.value).getTime() > now.getTime() - dayMs
    )
      return false;
    await tx.setting.upsert({
      where: { key: maintenanceKey },
      create: { key: maintenanceKey, value: now.toISOString() },
      update: { value: now.toISOString() },
    });
    return true;
  });
  if (!claimed) return;

  const cutoff = new Date(now.getTime() + expiryWindowMs);
  const accounts = await db.account.findMany({
    where: { status: "CONNECTED", tokenExpiresAt: { lte: cutoff } },
    select: { id: true, platform: true, refreshTokenEnc: true },
  });
  for (const account of accounts) {
    const canRefresh =
      account.platform === "THREADS" ||
      (account.refreshTokenEnc &&
        ["YOUTUBE", "TIKTOK", "LINKEDIN", "BLUESKY"].includes(
          account.platform,
        ));
    if (canRefresh) {
      try {
        // Same exchange, token rotation and encryption as the on-demand path.
        await credentials(account.id, expiryWindowMs);
        continue;
      } catch {
        // Provider errors can contain credentials. Never log or persist them.
      }
    }
    // Re-read after HTTP: a concurrent reconnection may have replaced the expiry.
    const current = await db.account.findUnique({
      where: { id: account.id },
      select: {
        status: true,
        platform: true,
        username: true,
        tokenExpiresAt: true,
      },
    });
    if (
      current?.status !== "CONNECTED" ||
      !current.tokenExpiresAt ||
      current.tokenExpiresAt > cutoff
    )
      continue;
    const id =
      "account-expiring:" +
      createHash("sha256")
        .update(`${account.id}:${current.tokenExpiresAt.toISOString()}`)
        .digest("hex");
    await db.notification.upsert({
      where: { id },
      create: {
        id,
        kind: "account_expiring",
        message: `Le compte ${platformNames[current.platform]} ${current.username} expire le ${current.tokenExpiresAt.toLocaleDateString("fr-FR", { timeZone: "Africa/Algiers" })} : cliquer sur Reconnecter dans Comptes sociaux.`,
      },
      update: {},
    });
  }
}
