export * from "./crypto";
export * from "./dates";
export const platforms = [
  "INSTAGRAM",
  "FACEBOOK",
  "WHATSAPP",
  "TIKTOK",
  "YOUTUBE",
  "LINKEDIN",
  "THREADS",
  "BLUESKY",
  "TELEGRAM",
] as const;
export const pollingDefaults = {
  discover: 90,
  metrics_48h: 30,
  metrics_30d: 60,
  metrics_old: 10080,
  followers: 1440,
  comments: 5,
  dms: 5,
} as const;
export function assertSessionConnection(url: string) {
  const parsed = new URL(url);
  if (
    !["postgres:", "postgresql:"].includes(parsed.protocol) ||
    parsed.port === "6543" ||
    parsed.searchParams.get("pgbouncer") === "true"
  ) {
    throw new Error(
      "pg-boss exige PostgreSQL direct ou pooler session, jamais le mode transaction (6543).",
    );
  }
}
