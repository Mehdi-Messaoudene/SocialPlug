import { z } from "zod";
import { currentSession, assertOrigin } from "@/lib/session";
import {
  getIntegrationStatuses,
  saveIntegrationSettings,
  clearIntegrationSettings,
  DomainError,
} from "@socialplug/core";
export const dynamic = "force-dynamic";
const headers = { "Cache-Control": "no-store" };
export async function GET() {
  if (!(await currentSession()))
    return Response.json(
      { error: "Connexion requise." },
      { status: 401, headers },
    );
  return Response.json({ result: await getIntegrationStatuses() }, { headers });
}
export async function POST(request: Request) {
  try {
    if (!(await currentSession()))
      return Response.json(
        { error: "Connexion requise." },
        { status: 401, headers },
      );
    await assertOrigin();
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 64 * 1024)
      return Response.json(
        { error: "Demande trop volumineuse." },
        { status: 413, headers },
      );
    const body = z
      .object({
        action: z.enum(["save", "clear"]),
        group: z.string(),
        fields: z.record(z.string(), z.string()).optional(),
      })
      .strict()
      .parse(JSON.parse(raw));
    const result =
      body.action === "clear"
        ? await clearIntegrationSettings(body.group)
        : await saveIntegrationSettings({
            group: body.group,
            fields: body.fields ?? {},
          });
    return Response.json({ result }, { headers });
  } catch (error) {
    return Response.json(
      {
        error:
          error instanceof DomainError
            ? error.message
            : "Identifiants non enregistrés. Vérifiez les champs saisis.",
        code:
          error instanceof DomainError ? error.code : "INVALID_CONFIGURATION",
      },
      { status: 400, headers },
    );
  }
}
