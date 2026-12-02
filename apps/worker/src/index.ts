import { PgBoss } from "pg-boss";
import { getDb } from "../../../packages/db/src/index";
import { assertSessionConnection } from "../../../packages/shared/src/index";
import {
  registerWorkers,
  reconcileJobs,
  recoverInterruptedWork,
} from "../../../packages/core/src/runtime";
assertSessionConnection(process.env.DATABASE_URL ?? "");
const db = getDb();
const boss = new PgBoss({
  connectionString: process.env.DATABASE_URL!,
  application_name: "socialplug-worker",
  connectionTimeoutMillis: 5000,
});
boss.on("error", () => {
  console.error(
    "Erreur de file PostgreSQL ; vérifier la connexion et les journaux locaux.",
  );
  void shutdown(1);
});
let timer: NodeJS.Timeout | undefined;
let stopping = false;
async function shutdown(code = 0) {
  if (stopping) return;
  stopping = true;
  clearInterval(timer);
  await boss.stop({ graceful: true }).catch(() => undefined);
  await db.workerHeartbeat
    .deleteMany({ where: { id: "main" } })
    .catch(() => undefined);
  await db.$disconnect();
  process.exit(code);
}
async function beat() {
  await db.workerHeartbeat.upsert({
    where: { id: "main" },
    create: { id: "main" },
    update: { seenAt: new Date() },
  });
}
try {
  await boss.start();
  await recoverInterruptedWork();
  await registerWorkers(boss);
  await beat();
  let ticking = false;
  const tick = async () => {
    if (ticking) return;
    ticking = true;
    try {
      await beat();
      await reconcileJobs(boss);
      await boss.send(
        "workflow-tick",
        {},
        { singletonKey: "main", singletonSeconds: 15 },
      );
    } catch {
      console.error(
        "Cycle worker interrompu ; nouvelle tentative au cycle suivant.",
      );
    } finally {
      ticking = false;
    }
  };
  await tick();
  timer = setInterval(() => void tick(), 15_000);
  process.on("SIGINT", () => void shutdown());
  process.on("SIGTERM", () => void shutdown());
  console.log(
    "Worker SocialPlug prêt : publications confirmées et workflows explicitement activés.",
  );
} catch {
  console.error(
    "Worker indisponible : vérifier DATABASE_URL (direct/session) et les migrations.",
  );
  await shutdown(1);
}
