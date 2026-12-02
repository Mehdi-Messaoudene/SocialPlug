import { z } from "zod";
import { getDb } from "../../db/src/index";
import { encryptToken, decryptToken } from "../../shared/src/crypto";
import {
  integrationDefinitions,
  integrationGroupIds,
  type IntegrationGroupId,
  type IntegrationStatus,
} from "../../shared/src/integrations";
import { DomainError, required, type Platform } from "./domain";
const oauthPlatforms: Partial<Record<IntegrationGroupId, Platform[]>> = {
  meta: ["FACEBOOK", "INSTAGRAM"],
  youtube: ["YOUTUBE"],
  linkedin: ["LINKEDIN"],
  threads: ["THREADS"],
  tiktok: ["TIKTOK"],
  relay: ["THREADS", "TIKTOK"],
};
const groupSchema = z.enum(integrationGroupIds);
export const integrationSettingKey = (group: IntegrationGroupId) =>
  `integration:${group}`;
const environmentValues = (group: IntegrationGroupId) =>
  Object.fromEntries(
    integrationDefinitions[group].fields
      .filter((f) => process.env[f.key]?.trim())
      .map((f) => [f.key, process.env[f.key]!.trim()]),
  );
const envelope = (
  group: IntegrationGroupId,
  values: Record<string, string>,
) => ({
  valueEnc: encryptToken(
    JSON.stringify(values),
    required("TOKEN_ENC_KEY"),
    `integration:${group}`,
  ),
});
function decode(
  group: IntegrationGroupId,
  value: unknown,
): Record<string, string> {
  try {
    const stored = z.object({ valueEnc: z.string() }).parse(value);
    return z
      .record(z.string(), z.string())
      .parse(
        JSON.parse(
          decryptToken(
            stored.valueEnc,
            required("TOKEN_ENC_KEY"),
            `integration:${group}`,
          ),
        ),
      );
  } catch {
    throw new DomainError(
      "CONFIGURATION_UNREADABLE",
      "Identifiants illisibles. Vérifiez la clé locale ou réenregistrez cette application.",
    );
  }
}
function defaults(group: IntegrationGroupId, values: Record<string, string>) {
  return {
    ...Object.fromEntries(
      integrationDefinitions[group].fields
        .filter((f) => f.defaultValue)
        .map((f) => [f.key, f.defaultValue!]),
    ),
    ...values,
  };
}
/** Lecture serveur uniquement ; aucune valeur secrète dans les réponses du dashboard. */
export async function getIntegrationValues(
  group: IntegrationGroupId,
): Promise<Record<string, string>> {
  const row = await getDb().setting.findUnique({
    where: { key: integrationSettingKey(group) },
  });
  return defaults(
    group,
    row ? decode(group, row.value) : environmentValues(group),
  );
}
export async function getIntegrationStatuses(): Promise<IntegrationStatus[]> {
  const rows = await getDb().setting.findMany({
    where: { key: { in: integrationGroupIds.map(integrationSettingKey) } },
  });
  const unreadable = new Set<IntegrationGroupId>();
  const values = Object.fromEntries(
    integrationGroupIds.map((group) => {
      const row = rows.find((r) => r.key === integrationSettingKey(group));
      try {
        return [
          group,
          defaults(
            group,
            row ? decode(group, row.value) : environmentValues(group),
          ),
        ];
      } catch {
        unreadable.add(group);
        return [group, defaults(group, {})];
      }
    }),
  ) as Record<IntegrationGroupId, Record<string, string>>;
  const origin = (process.env.APP_ORIGIN ?? "http://127.0.0.1:3000").replace(
    /\/$/,
    "",
  );
  const relay = values.relay.RELAY_URL?.replace(/\/$/, "");
  return integrationGroupIds.map((group) => {
    const fields = integrationDefinitions[group].fields;
    const stored = rows.some((r) => r.key === integrationSettingKey(group));
    const redirects: Partial<Record<IntegrationGroupId, string[]>> = {
      meta: [
        `${origin}/oauth/callback/facebook`,
        `${origin}/oauth/callback/instagram`,
      ],
      youtube: [`${origin}/oauth/callback/youtube`],
      linkedin: [`${origin}/oauth/callback/linkedin`],
      threads: relay ? [`${relay}/oauth/threads`] : [],
      tiktok: relay ? [`${relay}/oauth/tiktok`] : [],
    };
    return {
      id: group,
      source: stored
        ? "database"
        : fields.some((f) => f.required && process.env[f.key]?.trim())
          ? "environment"
          : "empty",
      ready:
        !unreadable.has(group) &&
        fields
          .filter((f) => f.required)
          .every((f) => Boolean(values[group][f.key])),
      fields: Object.fromEntries(
        fields.map((f) => [
          f.key,
          {
            configured: Boolean(values[group][f.key]),
            ...(!f.secret ? { value: values[group][f.key] ?? "" } : {}),
          },
        ]),
      ),
      redirectUrls: redirects[group] ?? [],
      ...(unreadable.has(group)
        ? {
            error:
              "Configuration illisible. Effacez-la puis saisissez de nouveau les identifiants.",
          }
        : {}),
    };
  });
}
export async function saveIntegrationSettings(input: unknown) {
  const { group, fields } = z
    .object({
      group: groupSchema,
      fields: z.record(z.string(), z.string().max(16000)),
    })
    .strict()
    .parse(input);
  const definition = integrationDefinitions[group];
  const patch: Record<string, string> = {};
  for (const [key, raw] of Object.entries(fields)) {
    const field = definition.fields.find((f) => f.key === key);
    if (!field)
      throw new DomainError(
        "INVALID_CONFIGURATION_FIELD",
        "Champ de configuration non autorisé.",
      );
    const value = raw.trim();
    if (field.secret && !value) continue; // Un champ secret vide conserve la valeur en place.
    if (/[\r\n\0]/.test(value))
      throw new DomainError(
        "INVALID_CONFIGURATION_VALUE",
        "Valeur de configuration invalide.",
      );
    if (field.url && value) {
      let url: URL;
      try {
        url = new URL(value);
      } catch {
        throw new DomainError(
          "INVALID_CONFIGURATION_URL",
          "Saisissez une adresse HTTPS valide.",
        );
      }
      if (
        url.protocol !== "https:" ||
        url.username ||
        url.password ||
        url.search ||
        url.hash
      )
        throw new DomainError(
          "INVALID_CONFIGURATION_URL",
          "Saisissez une adresse HTTPS sans identifiant, paramètre ou fragment.",
        );
      patch[key] = url.href.replace(/\/$/, "");
    } else patch[key] = value;
  }
  const key = integrationSettingKey(group);
  await getDb().$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key },
      create: { key, value: envelope(group, environmentValues(group)) },
      update: {},
    });
    await tx.$queryRaw`SELECT key FROM "Setting" WHERE key=${key} FOR UPDATE`;
    const row = await tx.setting.findUniqueOrThrow({ where: { key } });
    const current = decode(group, row.value);
    const next = { ...current, ...patch };
    await tx.setting.update({
      where: { key },
      data: { value: envelope(group, next) },
    });
    if (
      oauthPlatforms[group] &&
      Object.entries(patch).some(([key, value]) => current[key] !== value)
    )
      await tx.oAuthState.deleteMany({
        where: { platform: { in: oauthPlatforms[group] } },
      });
  });
  return getIntegrationStatuses();
}
/** Un enregistrement vide empêche aussi la réactivation implicite d'une ancienne valeur .env. */
export async function clearIntegrationSettings(input: unknown) {
  const group = groupSchema.parse(input);
  const key = integrationSettingKey(group);
  await getDb().$transaction(async (tx) => {
    await tx.setting.upsert({
      where: { key },
      create: { key, value: envelope(group, {}) },
      update: { value: envelope(group, {}) },
    });
    if (oauthPlatforms[group])
      await tx.oAuthState.deleteMany({
        where: { platform: { in: oauthPlatforms[group] } },
      });
  });
  return getIntegrationStatuses();
}
