import { z } from "zod";
import { currentSession, assertOrigin } from "@/lib/session";
import { runTool, DomainError, publicView } from "@socialplug/core";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  try {
    if (!(await currentSession()))
      return Response.json({ error: "Connexion requise." }, { status: 401 });
    await assertOrigin();
    const raw = await request.text();
    if (Buffer.byteLength(raw) > 256 * 1024)
      return Response.json(
        { error: "Demande trop volumineuse." },
        { status: 413 },
      );
    const body = z
      .object({
        operation: z.string().max(100),
        input: z.unknown().default({}),
      })
      .parse(JSON.parse(raw));
    return Response.json({
      result: publicView(await runTool(body.operation, body.input)),
    });
  } catch (e) {
    return Response.json(
      {
        error:
          e instanceof DomainError
            ? e.message
            : e instanceof z.ZodError
              ? e.issues.map((v) => v.message).join(" ; ")
              : "Opération impossible. Vérifiez les paramètres et la connexion.",
        code: e instanceof DomainError ? e.code : "REQUEST_FAILED",
      },
      { status: 400 },
    );
  }
}
