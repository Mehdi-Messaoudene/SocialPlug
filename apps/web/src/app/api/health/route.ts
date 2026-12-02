import { currentSession } from "@/lib/session";
import { getHealth } from "@socialplug/core";
export const dynamic = "force-dynamic";
export async function GET() {
  try {
    if (!(await currentSession()))
      return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
    return Response.json(await getHealth());
  } catch {
    return Response.json({ error: "DATABASE_UNAVAILABLE" }, { status: 503 });
  }
}
