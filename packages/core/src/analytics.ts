import { getDb } from "../../db/src/index";
import { getAdapter } from "./accounts";
import { DomainError } from "./domain";
import { ingestEngagement, syncConversations } from "./inbox";
import { pollTelegram } from "./events";
export async function syncAccount(accountId: string, task = "discover") {
  const db = getDb();
  const adapter = await getAdapter(accountId);
  const now = new Date();
  if (task === "discover") {
    if (!adapter.discover) throw new DomainError("UNSUPPORTED");
    for (const row of await adapter.discover()) {
      const publishedAt = new Date(row.publishedAt);
      if (!row.externalId || Number.isNaN(publishedAt.getTime())) continue;
      await db.externalPost.upsert({
        where: {
          accountId_externalId: { accountId, externalId: row.externalId },
        },
        create: {
          accountId,
          externalId: row.externalId,
          publishedAt,
          caption: row.caption ?? "",
          type: row.type ?? "POST",
          permalink: row.permalink,
        },
        update: { caption: row.caption ?? "", permalink: row.permalink },
      });
    }
  } else if (task === "followers") {
    if (!adapter.followers) throw new DomainError("UNSUPPORTED");
    const followers = await adapter.followers();
    if (!Number.isFinite(followers))
      throw new DomainError("METRIC_UNAVAILABLE");
    await db.followerSnapshot.create({ data: { accountId, followers } });
  } else if (task === "dms")
    return adapter.platform === "TELEGRAM"
      ? pollTelegram(accountId)
      : syncConversations(accountId);
  else {
    await db.externalPost.updateMany({
      where: {
        accountId,
        publishedAt: { lt: new Date(Date.now() - 180 * 86400_000) },
      },
      data: { frozen: true },
    });
    const interval =
      task === "metrics_48h"
        ? { gte: new Date(Date.now() - 2 * 86400_000) }
        : task === "metrics_30d"
          ? {
              gte: new Date(Date.now() - 30 * 86400_000),
              lt: new Date(Date.now() - 2 * 86400_000),
            }
          : { lt: new Date(Date.now() - 30 * 86400_000) };
    const posts = await db.externalPost.findMany({
      where: {
        accountId,
        frozen: false,
        ...(task === "comments" ? {} : { publishedAt: interval }),
      },
      take: 500,
      orderBy: { publishedAt: "desc" },
    });
    if (task === "comments") {
      if (adapter.notifications)
        for (const notification of await adapter.notifications())
          await ingestEngagement(accountId, notification);
      if (!adapter.comments) throw new DomainError("UNSUPPORTED");
      for (const post of posts)
        for (const comment of await adapter.comments(post.externalId))
          await ingestEngagement(accountId, comment, post.id);
    } else {
      if (!adapter.metrics) throw new DomainError("UNSUPPORTED");
      const rows = await adapter.metrics(posts.map((p) => p.externalId));
      for (const row of rows) {
        const post = posts.find((p) => p.externalId === row.externalId);
        if (!post) continue;
        const data: Record<string, number> = {};
        for (const key of [
          "views",
          "reach",
          "likes",
          "comments",
          "shares",
          "saves",
          "clicks",
        ]) {
          if (
            typeof row[key] === "number" &&
            Number.isFinite(row[key]) &&
            row[key] >= 0
          )
            data[key] = Math.round(row[key]);
        }
        await db.metricSnapshot.create({
          data: { externalPostId: post.id, takenAt: now, ...data },
        });
      }
    }
  }
  return { syncedAt: now };
}
export async function analyticsSummary(days = 30, accountId?: string) {
  const db = getDb();
  const start = new Date(Date.now() - days * 86400_000);
  const before = new Date(Date.now() - days * 2 * 86400_000);
  const posts = await db.externalPost.findMany({
    where: {
      ...(accountId ? { accountId } : {}),
      publishedAt: { gte: before },
    },
    include: {
      account: { select: { id: true, username: true, platform: true } },
      metrics: { orderBy: { takenAt: "desc" }, take: 1 },
    },
    orderBy: { publishedAt: "desc" },
    take: 2000,
  });
  const keys = [
    "views",
    "reach",
    "likes",
    "comments",
    "shares",
    "saves",
    "clicks",
  ] as const;
  const sum = (rows: typeof posts) =>
    Object.fromEntries(
      keys.map((k) => [
        k,
        rows.some((p) => p.metrics[0]?.[k] != null)
          ? rows.reduce((s, p) => s + (p.metrics[0]?.[k] ?? 0), 0)
          : null,
      ]),
    );
  const current = posts.filter((p) => p.publishedAt >= start);
  const previous = posts.filter((p) => p.publishedAt < start);
  const top = [...current]
    .sort(
      (a, b) =>
        (b.metrics[0]?.likes ?? 0) +
        (b.metrics[0]?.comments ?? 0) +
        (b.metrics[0]?.shares ?? 0) -
        ((a.metrics[0]?.likes ?? 0) +
          (a.metrics[0]?.comments ?? 0) +
          (a.metrics[0]?.shares ?? 0)),
    )
    .slice(0, 10);
  const timeseries = await db.metricSnapshot.findMany({
    where: { takenAt: { gte: start }, post: accountId ? { accountId } : {} },
    orderBy: { takenAt: "asc" },
    take: 10000,
    include: { post: { select: { accountId: true } } },
  });
  const followers = await db.followerSnapshot.findMany({
    where: { ...(accountId ? { accountId } : {}), takenAt: { gte: start } },
    orderBy: { takenAt: "asc" },
    take: 5000,
  });
  const sync = await db.pollingConfig.findMany({
    where: accountId
      ? {
          platform: (
            await db.account.findUniqueOrThrow({ where: { id: accountId } })
          ).platform,
        }
      : {},
    select: {
      platform: true,
      task: true,
      lastSyncAt: true,
      nextSyncAt: true,
      enabled: true,
    },
  });
  const cells = new Map<
    string,
    { day: number; hour: number; engagement: number; posts: number }
  >();
  const timezone = await db.setting.findUnique({ where: { key: "timezone" } });
  const zone =
    typeof timezone?.value === "string" ? timezone.value : "Africa/Algiers";
  for (const p of current) {
    if (!p.metrics.length) continue;
    const parts = new Intl.DateTimeFormat("en-US", {
      timeZone: zone,
      weekday: "short",
      hour: "numeric",
      hourCycle: "h23",
    }).formatToParts(p.publishedAt);
    const day = ["Sun", "Mon", "Tue", "Wed", "Thu", "Fri", "Sat"].indexOf(
      parts.find((v) => v.type === "weekday")!.value,
    );
    const hour = Number(parts.find((v) => v.type === "hour")!.value);
    const key = `${day}:${hour}`;
    const v = cells.get(key) ?? { day, hour, engagement: 0, posts: 0 };
    v.engagement +=
      (p.metrics[0]?.likes ?? 0) +
      (p.metrics[0]?.comments ?? 0) +
      (p.metrics[0]?.shares ?? 0);
    v.posts++;
    cells.set(key, v);
  }
  return {
    days,
    definition:
      "Somme des derniers compteurs disponibles des posts publiés dans chaque période (mesures cumulatives, pas un flux quotidien).",
    current: sum(current),
    previous: sum(previous),
    postCount: current.length,
    top,
    timeseries,
    followers,
    sync,
    bestTimes: [...cells.values()].sort(
      (a, b) => b.engagement / b.posts - a.engagement / a.posts,
    ),
    byAccount: [...new Set(current.map((p) => p.accountId))].map((id) => ({
      accountId: id,
      ...sum(current.filter((p) => p.accountId === id)),
    })),
  };
}
