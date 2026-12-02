import { createHash } from "node:crypto";
import { readFile, realpath, stat, unlink } from "node:fs/promises";
import path from "node:path";
import sharp from "sharp";
import { z } from "zod";
import { getDb } from "../../db/src/index";
import { zonedDateTimeToUtc } from "../../shared/src/dates";
import { DomainError } from "./domain";
import { detectMedia, uploadBytes } from "./media";
import { savePost } from "./posts";

const calendarSchema = z.object({
  fuseau: z.string().min(1),
  items: z
    .array(
      z.object({
        id: z.string().min(1).max(100),
        title: z.string().min(1).max(300),
        kind: z.enum(["Image", "Carrousel", "Reel"]),
        networks: z.literal("Instagram + Facebook"),
        caption: z.string().min(1).max(2200),
        proposed: z.string().regex(/^\d{4}-\d{2}-\d{2}$/),
        time: z.string().regex(/^\d{2}:\d{2}$/),
        media: z.array(z.string().min(1)).min(1).max(10),
      }),
    )
    .min(1)
    .max(100),
});
const inventorySchema = z.array(
  z.object({ fichier: z.string(), sha256: z.string().regex(/^[a-f0-9]{64}$/) }),
);
const parseJson = (bytes: Buffer) =>
  JSON.parse(bytes.toString("utf8").replace(/^\uFEFF/, ""));
const digest = (bytes: Buffer | string) =>
  createHash("sha256").update(bytes).digest("hex");
export type EditorialPlan = Awaited<ReturnType<typeof inspectEditorialFolder>>;

/** Local operator only: never expose arbitrary server paths through an HTTP/MCP tool. */
export async function inspectEditorialFolder(directory: string) {
  const root = await realpath(directory);
  const file = async (relative: string) => {
    if (
      path.isAbsolute(relative) ||
      /^[a-z]:/i.test(relative) ||
      relative.split(/[\\/]/).includes("..")
    )
      throw new DomainError(
        "IMPORT_PATH",
        "Chemin de média hors du dossier autorisé.",
      );
    const resolved = await realpath(path.resolve(root, relative));
    const rel = path.relative(root, resolved);
    if (!rel || rel.startsWith("..") || path.isAbsolute(rel))
      throw new DomainError("IMPORT_PATH");
    const info = await stat(resolved);
    if (!info.isFile() || info.size > 50 * 1024 * 1024)
      throw new DomainError(
        "IMPORT_FILE_SIZE",
        "Fichier absent ou supérieur à 50 Mo.",
      );
    return readFile(resolved);
  };
  const raw = await file("Calendrier_editorial_Mois_4.json");
  const document = calendarSchema.parse(parseJson(raw));
  if (new Set(document.items.map((x) => x.id)).size !== document.items.length)
    throw new DomainError("IMPORT_DUPLICATE_ID");
  const inventoryRaw = await file("INVENTAIRE_SOURCES.json");
  const inventory = inventorySchema.parse(parseJson(inventoryRaw));
  const hashes = new Map<string, string>();
  for (const item of inventory) {
    const hash = digest(await file(item.fichier));
    if (hash !== item.sha256)
      throw new DomainError(
        "IMPORT_HASH_MISMATCH",
        `Fichier modifié : ${item.fichier}`,
      );
    hashes.set(item.fichier, hash);
  }
  const items = [];
  for (const item of document.items) {
    const scheduledFor = zonedDateTimeToUtc(
      `${item.proposed}T${item.time}`,
      document.fuseau,
    );
    const publishable: {
      source: string;
      sha256: string;
      bytes: Buffer;
      mime: string;
    }[] = [];
    const attachments: { source: string; sha256: string }[] = [];
    for (const source of item.media) {
      const hash = hashes.get(source);
      if (!hash)
        throw new DomainError(
          "IMPORT_UNVERIFIED_FILE",
          `Fichier absent de l’inventaire : ${source}`,
        );
      const bytes = await file(source);
      if (digest(bytes) !== hash) throw new DomainError("IMPORT_HASH_MISMATCH");
      if (item.kind === "Reel" && !/\.mp4$/i.test(source)) {
        attachments.push({ source, sha256: hash });
        continue;
      }
      const detected = detectMedia(bytes);
      if (
        item.kind === "Reel"
          ? detected.mime !== "video/mp4"
          : !detected.mime.startsWith("image/")
      )
        throw new DomainError("IMPORT_MEDIA_KIND");
      const converted = detected.mime.startsWith("image/")
        ? await sharp(bytes)
            .rotate()
            .flatten({ background: "#ffffff" })
            .jpeg({ quality: 95, chromaSubsampling: "4:4:4" })
            .toBuffer()
        : bytes;
      if (detected.mime.startsWith("image/")) {
        const info = await sharp(converted).metadata();
        const ratio = (info.width ?? 0) / (info.height ?? 1);
        if (ratio < 0.8 || ratio > 1.91 || converted.length > 8 * 1024 * 1024)
          throw new DomainError(
            "IMPORT_IMAGE_FORMAT",
            "Image hors des dimensions/du poids de publication Instagram.",
          );
      }
      publishable.push({
        source,
        sha256: hash,
        bytes: converted,
        mime: detected.mime.startsWith("image/") ? "image/jpeg" : detected.mime,
      });
    }
    if (
      (item.kind === "Carrousel" && publishable.length < 2) ||
      (item.kind !== "Carrousel" && publishable.length !== 1)
    )
      throw new DomainError("IMPORT_MEDIA_COUNT");
    items.push({ ...item, scheduledFor, publishable, attachments });
  }
  return {
    root,
    batchId: digest(root).slice(0, 24),
    fingerprint: digest(Buffer.concat([raw, inventoryRaw])),
    timezone: document.fuseau,
    verifiedFiles: inventory.length,
    items,
  };
}

/** Atomic draft import: no cloud uploads, no approval, no scheduling jobs. */
export async function importEditorialDrafts(
  plan: EditorialPlan,
  accountIds: string[],
) {
  const db = getDb();
  const ids = [...new Set(accountIds)].sort();
  if (!ids.length) throw new DomainError("IMPORT_ACCOUNTS_REQUIRED");
  const accounts = await db.account.findMany({
    where: { id: { in: ids } },
    select: { id: true, profileId: true, platform: true, status: true },
  });
  if (
    accounts.length !== ids.length ||
    accounts.some(
      (x) =>
        !["FACEBOOK", "INSTAGRAM"].includes(x.platform) ||
        x.status !== "CONNECTED",
    ) ||
    new Set(accounts.map((x) => x.profileId)).size !== 1
  )
    throw new DomainError("IMPORT_ACCOUNTS_INVALID");
  const key = `editorial-import:${plan.batchId}`;
  const ownedFiles: string[] = [];
  try {
    return await db.$transaction(
      async (tx) => {
        await tx.setting.createMany({
          data: [{ key, value: {} }],
          skipDuplicates: true,
        });
        await tx.$queryRaw`SELECT key FROM "Setting" WHERE key=${key} FOR UPDATE`;
        const existing = (
          await tx.setting.findUniqueOrThrow({ where: { key } })
        ).value as Record<string, unknown>;
        if (existing.fingerprint) {
          if (
            existing.fingerprint !== plan.fingerprint ||
            JSON.stringify(existing.accountIds) !== JSON.stringify(ids)
          )
            throw new DomainError(
              "IMPORT_CHANGED",
              "Ce dossier a déjà été importé avec un contenu ou des comptes différents. Aucun brouillon n’a été écrasé.",
            );
          return { created: false, receipt: existing };
        }
        const items = [];
        for (const item of plan.items) {
          const mediaIds = [];
          for (const media of item.publishable) {
            const saved = await uploadBytes(media.bytes, tx);
            ownedFiles.push(saved.localPath);
            mediaIds.push(saved.id);
          }
          const post = await savePost(
            {
              profileId: accounts[0]!.profileId,
              text: item.caption,
              accountIds: ids,
              mediaIds,
              timezone: plan.timezone,
              proposedFor: item.scheduledFor,
              options: Object.fromEntries(
                ids.map((id) => [id, { kind: "FEED" }]),
              ),
            },
            undefined,
            tx,
          );
          // DRAFT + approvedAt=null: proposed date is visible, but the worker cannot send it.
          items.push({
            sourceId: item.id,
            title: item.title,
            kind: item.kind,
            postId: post.id,
            scheduledFor: item.scheduledFor,
            mediaIds,
            sources: item.publishable.map((m) => ({
              source: m.source,
              sha256: m.sha256,
            })),
            attachments: item.attachments,
          });
        }
        const receipt = {
          batchId: plan.batchId,
          source: plan.root,
          fingerprint: plan.fingerprint,
          accountIds: ids,
          timezone: plan.timezone,
          importedAt: new Date().toISOString(),
          status: "DRAFT",
          verifiedFiles: plan.verifiedFiles,
          items,
        };
        await tx.setting.update({ where: { key }, data: { value: receipt } });
        return { created: true, receipt };
      },
      { timeout: 120000, maxWait: 15000 },
    );
  } catch (error) {
    // Only UUID files created by this attempt; source folder is never modified.
    await Promise.all(
      ownedFiles.map((file) => unlink(file).catch(() => undefined)),
    );
    throw error;
  }
}
