import { readFile } from "node:fs/promises";
import { getDb } from "@socialplug/db";
import { currentSession } from "@/lib/session";
export async function GET(
  _request: Request,
  { params }: { params: Promise<{ id: string }> },
) {
  if (!(await currentSession())) return new Response(null, { status: 401 });
  const { id } = await params;
  const media = await getDb().media.findUnique({ where: { id } });
  if (!media) return new Response(null, { status: 404 });
  try {
    return new Response(await readFile(media.localPath), {
      headers: {
        "Content-Type": media.mime,
        "Content-Disposition": "inline",
        "Cache-Control": "private, no-store",
        "X-Content-Type-Options": "nosniff",
      },
    });
  } catch {
    return new Response(null, { status: 404 });
  }
}
