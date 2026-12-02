import { createClient } from "@supabase/supabase-js";
import type { Prisma } from "../../db/generated/client";
import { randomUUID } from "node:crypto";
import {
  mkdir,
  readFile,
  writeFile,
  stat,
  unlink,
  realpath,
} from "node:fs/promises";
import path from "node:path";
import { getDb } from "../../db/src/index";
import { DomainError } from "./domain";
import { getIntegrationValues } from "./integration-settings";
const maxBytes = 128 * 1024 * 1024;
export const archiveDir = () =>
  path.resolve(
    process.env.SOCIALPLUG_ROOT ?? process.cwd(),
    process.env.MEDIA_ARCHIVE_DIR ?? ".local/media",
  );
export function detectMedia(bytes: Buffer): { mime: string; ext: string } {
  if (bytes.subarray(0, 3).equals(Buffer.from([255, 216, 255])))
    return { mime: "image/jpeg", ext: "jpg" };
  if (
    bytes.subarray(0, 8).equals(Buffer.from([137, 80, 78, 71, 13, 10, 26, 10]))
  )
    return { mime: "image/png", ext: "png" };
  if (bytes.subarray(0, 3).toString() === "GIF")
    return { mime: "image/gif", ext: "gif" };
  if (
    bytes.subarray(0, 4).toString() === "RIFF" &&
    bytes.subarray(8, 12).toString() === "WEBP"
  )
    return { mime: "image/webp", ext: "webp" };
  if (bytes.subarray(4, 8).toString() === "ftyp")
    return { mime: "video/mp4", ext: "mp4" };
  if (bytes.subarray(0, 4).equals(Buffer.from([26, 69, 223, 163])))
    return { mime: "video/webm", ext: "webm" };
  throw new DomainError(
    "UNSUPPORTED_MEDIA",
    "Fichier image/vidéo non reconnu.",
  );
}
export async function uploadBytes(
  bytes: Buffer,
  transaction?: Prisma.TransactionClient,
) {
  if (bytes.length === 0 || bytes.length > maxBytes)
    throw new DomainError("MEDIA_SIZE", "Média vide ou supérieur à 128 Mo.");
  const { mime, ext } = detectMedia(bytes);
  await mkdir(archiveDir(), { recursive: true });
  const localPath = path.join(archiveDir(), `${randomUUID()}.${ext}`);
  await writeFile(localPath, bytes, { flag: "wx" });
  try {
    return await (transaction ?? getDb()).media.create({
      data: {
        localPath,
        mime,
        size: BigInt(bytes.length),
        archivedAt: new Date(),
      },
    });
  } catch (e) {
    await unlink(localPath);
    throw e;
  }
}
export async function uploadMedia(source: string) {
  if (/^https:\/\//i.test(source)) {
    const url = new URL(source);
    const allowed = (process.env.MEDIA_SOURCE_HOSTS ?? "")
      .split(",")
      .filter(Boolean);
    if (!allowed.includes(url.hostname) || url.username || url.password)
      throw new DomainError(
        "MEDIA_HOST_NOT_ALLOWED",
        "Ajoutez le domaine de cette URL à MEDIA_SOURCE_HOSTS ou utilisez un fichier local.",
      );
    const r = await fetch(url, {
      redirect: "error",
      signal: AbortSignal.timeout(30_000),
    });
    if (!r.ok) throw new DomainError("MEDIA_DOWNLOAD_FAILED");
    const reader = r.body?.getReader();
    if (!reader) throw new DomainError("EMPTY_MEDIA");
    const chunks: Buffer[] = [];
    let size = 0;
    try {
      for (;;) {
        const v = await reader.read();
        if (v.done) break;
        size += v.value.length;
        if (size > maxBytes) throw new DomainError("MEDIA_SIZE");
        chunks.push(Buffer.from(v.value));
      }
    } finally {
      await reader.cancel();
    }
    return uploadBytes(Buffer.concat(chunks));
  }
  const resolved = await realpath(source);
  const info = await stat(resolved);
  if (!info.isFile() || info.size > maxBytes)
    throw new DomainError("MEDIA_SIZE");
  return uploadBytes(await readFile(resolved));
}
const storage = async () => {
  const config = await getIntegrationValues("storage");
  if (!config.SUPABASE_URL || !config.SUPABASE_SERVICE_KEY)
    throw new DomainError(
      "CONFIGURATION_REQUIRED",
      "Renseignez le stockage Supabase dans Réglages → Identifiants des applications.",
    );
  return createClient(config.SUPABASE_URL, config.SUPABASE_SERVICE_KEY, {
    auth: { persistSession: false, autoRefreshToken: false },
  }).storage.from(config.SUPABASE_MEDIA_BUCKET || "media");
};
export async function publicMedia(id: string) {
  let m = await getDb().media.findUniqueOrThrow({ where: { id } });
  const key = m.storagePath ?? `${m.id}/${path.basename(m.localPath)}`;
  const bucket = await storage();
  if (!m.storagePath) {
    const { error } = await bucket.upload(key, await readFile(m.localPath), {
      contentType: m.mime,
      upsert: true,
    });
    if (error) throw new DomainError("STORAGE_UPLOAD_FAILED");
    m = await getDb().media.update({
      where: { id },
      data: { storagePath: key },
    });
  }
  const { data, error } = await bucket.createSignedUrl(key, 86400);
  if (error || !data) throw new DomainError("STORAGE_SIGN_FAILED");
  return data.signedUrl;
}
export async function archivePostMedia(postId: string) {
  const relations = await getDb().postMedia.findMany({
    where: { postId },
    include: { media: true },
  });
  for (const { media: m } of relations) {
    await stat(m.localPath);
    if (!m.storagePath) continue;
    const pending = await getDb().postMedia.count({
      where: {
        mediaId: m.id,
        post: { status: { notIn: ["PUBLISHED", "UPLOADED"] } },
      },
    });
    if (pending) continue;
    const { error } = await (await storage()).remove([m.storagePath]);
    if (error) throw new DomainError("STORAGE_CLEANUP_FAILED");
    await getDb().media.update({
      where: { id: m.id },
      data: { storagePath: null, publicUrl: null, archivedAt: new Date() },
    });
  }
}
export async function deleteMedia(id: string) {
  const m = await getDb().media.findUniqueOrThrow({
    where: { id },
    include: { posts: true },
  });
  if (m.posts.length) throw new DomainError("MEDIA_IN_USE");
  if (m.storagePath) {
    const { error } = await (await storage()).remove([m.storagePath]);
    if (error) throw new DomainError("STORAGE_CLEANUP_FAILED");
  }
  await getDb().media.delete({ where: { id } });
  const target = await realpath(m.localPath);
  if (path.dirname(target) === (await realpath(archiveDir())))
    await unlink(target);
}
