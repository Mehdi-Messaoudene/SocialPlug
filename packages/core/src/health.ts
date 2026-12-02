import { getDb } from "../../db/src/index";
export async function getHealth() {
  const db = getDb();
  const [accounts, scheduled, heartbeat, notifications] = await Promise.all([
    db.account.count({ where: { status: "CONNECTED" } }),
    db.post.count({ where: { status: "SCHEDULED" } }),
    db.workerHeartbeat.findUnique({ where: { id: "main" } }),
    db.notification.findMany({
      orderBy: { createdAt: "desc" },
      take: 5,
      select: { id: true, message: true, createdAt: true },
    }),
  ]);
  const [table] = await db.$queryRaw<
    { exists: boolean }[]
  >`SELECT to_regclass('pgboss.job') IS NOT NULL AS exists`;
  let failedJobs: number | null = null;
  if (table?.exists) {
    const [result] = await db.$queryRaw<
      { count: bigint }[]
    >`SELECT count(*) AS count FROM pgboss.job WHERE state = 'failed'`;
    failedJobs = Number(result?.count ?? 0);
  }
  const [nextPosts, unread, unhandled, relay, accountStates] =
    await Promise.all([
      db.post.findMany({
        where: { status: "SCHEDULED" },
        orderBy: { scheduledFor: "asc" },
        take: 5,
        select: { id: true, text: true, scheduledFor: true },
      }),
      db.conversation.aggregate({ _sum: { unread: true } }),
      db.engagement.count({ where: { handled: false } }),
      db.inboundEvent.findFirst({
        orderBy: { receivedAt: "desc" },
        select: { receivedAt: true, processedAt: true },
      }),
      db.account.findMany({
        select: {
          id: true,
          username: true,
          platform: true,
          status: true,
          tokenExpiresAt: true,
        },
      }),
    ]);
  return {
    database: true,
    accounts,
    scheduled,
    failedJobs,
    workerOnline: Boolean(
      heartbeat && Date.now() - heartbeat.seenAt.getTime() < 90_000,
    ),
    workerSeenAt: heartbeat?.seenAt ?? null,
    notifications,
    nextPosts,
    unread: unread._sum.unread ?? 0,
    unhandled,
    relay,
    accountStates,
  };
}
