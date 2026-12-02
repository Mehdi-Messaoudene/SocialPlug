import { z } from "zod";
import { getDb } from "../../db/src/index";
import { credentials } from "./accounts";
import { graph } from "./adapters/http";
import { DomainError, type Remote } from "./domain";
export const adsCreateSchema = z.object({
  accountId: z.string(),
  adAccountId: z.string().regex(/^(act_)?\d+$/),
  type: z.enum(["campaign", "adset", "ad"]),
  name: z.string().min(1).max(200),
  data: z.record(z.string(), z.json()).default({}),
});
export async function adsRead(
  accountId: string,
  adAccountId: string,
  edge = "campaigns",
) {
  if (
    !/^(act_)?\d+$/.test(adAccountId) ||
    !["campaigns", "adsets", "ads", "insights", "account"].includes(edge)
  )
    throw new DomainError("INVALID_AD_QUERY");
  const { account, credentials: c } = await credentials(accountId);
  if (account.platform !== "FACEBOOK")
    throw new DomainError("FACEBOOK_REQUIRED");
  const id = adAccountId.startsWith("act_")
    ? adAccountId
    : `act_${adAccountId}`;
  return graph(
    edge === "account"
      ? `${id}?fields=id,name,currency,account_status`
      : `${id}/${edge}?${edge === "insights" ? "fields=campaign_id,campaign_name,impressions,reach,clicks,spend,actions&date_preset=last_30d" : "fields=id,name,status&limit=100"}`,
    c.token,
  );
}
export async function createAdEntity(input: unknown) {
  const v = adsCreateSchema.parse(input);
  const { account, credentials: c } = await credentials(v.accountId);
  if (account.platform !== "FACEBOOK")
    throw new DomainError("FACEBOOK_REQUIRED");
  for (const k of ["daily_budget", "lifetime_budget"]) {
    if (
      v.data[k] !== undefined &&
      (!Number.isSafeInteger(v.data[k]) || Number(v.data[k]) <= 0)
    )
      throw new DomainError(
        "BUDGET_CENTS_REQUIRED",
        "Budget entier positif en centimes.",
      );
  }
  const allowed: Record<string, string[]> = {
    campaign: ["objective", "special_ad_categories", "buying_type"],
    adset: [
      "campaign_id",
      "daily_budget",
      "lifetime_budget",
      "billing_event",
      "optimization_goal",
      "bid_amount",
      "targeting",
      "start_time",
      "end_time",
      "promoted_object",
    ],
    ad: ["adset_id", "creative"],
  };
  const data = Object.fromEntries(
    Object.entries(v.data).filter(([k]) => allowed[v.type]!.includes(k)),
  );
  if (v.type === "adset")
    data.promoted_object ??= { page_id: account.externalId };
  if (v.type === "campaign") {
    data.objective ??= "OUTCOME_ENGAGEMENT";
    data.special_ad_categories ??= [];
  }
  const id = v.adAccountId.startsWith("act_")
    ? v.adAccountId
    : `act_${v.adAccountId}`;
  const r = await graph(
    `${id}/${v.type === "campaign" ? "campaigns" : v.type === "adset" ? "adsets" : "ads"}`,
    c.token,
    { ...data, name: v.name, status: "PAUSED" },
  );
  return getDb().adEntity.upsert({
    where: {
      accountId_externalId: { accountId: v.accountId, externalId: r.id },
    },
    create: {
      accountId: v.accountId,
      externalId: r.id,
      type: v.type,
      name: v.name,
      status: "PAUSED",
      lastInsights: {},
    },
    update: { name: v.name, status: "PAUSED" },
  });
}
export async function updateAdEntity(
  accountId: string,
  externalId: string,
  data: Remote,
) {
  if (!/^\d+$/.test(externalId)) throw new DomainError("INVALID_AD_ID");
  const { account, credentials: c } = await credentials(accountId);
  if (account.platform !== "FACEBOOK")
    throw new DomainError("FACEBOOK_REQUIRED");
  const accepted = z
    .object({
      name: z.string().max(200).optional(),
      status: z.enum(["ACTIVE", "PAUSED", "ARCHIVED"]).optional(),
      daily_budget: z.number().int().positive().optional(),
      lifetime_budget: z.number().int().positive().optional(),
    })
    .strict()
    .parse(data);
  await graph(externalId, c.token, accepted);
  await getDb().adEntity.updateMany({
    where: { accountId, externalId },
    data: {
      ...(accepted.name ? { name: accepted.name } : {}),
      ...(accepted.status ? { status: accepted.status } : {}),
    },
  });
  return { updated: true };
}
