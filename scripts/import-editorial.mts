import { parseArgs } from "node:util";
import { getDb } from "../packages/db/src/index";
import {
  inspectEditorialFolder,
  importEditorialDrafts,
} from "../packages/core/src/editorial-import";
import { DomainError } from "../packages/core/src/domain";
const { values } = parseArgs({
  options: {
    source: { type: "string" },
    accounts: { type: "string" },
    apply: { type: "boolean", default: false },
  },
  strict: true,
});
const db = getDb();
try {
  if (!values.source)
    throw new Error(
      "Usage : pnpm editorial:import --source DOSSIER --accounts ID1,ID2 [--apply]",
    );
  const plan = await inspectEditorialFolder(values.source);
  console.log(
    JSON.stringify(
      {
        mode: values.apply ? "import-brouillons" : "apercu",
        batchId: plan.batchId,
        timezone: plan.timezone,
        verifiedFiles: plan.verifiedFiles,
        items: plan.items.map((x) => ({
          id: x.id,
          title: x.title,
          kind: x.kind,
          scheduledFor: x.scheduledFor,
          media: x.publishable.length,
          attachments: x.attachments.length,
        })),
        note: "Aucune publication ni programmation activée. Les couvertures/SRT restent annexes dans le dossier source ; Facebook reçoit actuellement les vidéos en format classique.",
      },
      null,
      2,
    ),
  );
  if (values.apply) {
    const ids = (values.accounts ?? "").split(",").filter(Boolean);
    const result = await importEditorialDrafts(plan, ids);
    console.log(JSON.stringify(result, null, 2));
  }
} catch (error) {
  console.error(
    error instanceof DomainError
      ? `${error.code}: ${error.message}`
      : "Import interrompu. Vérifiez le calendrier JSON, l’inventaire et les chemins des médias.",
  );
  process.exitCode = 1;
} finally {
  await db.$disconnect();
}
