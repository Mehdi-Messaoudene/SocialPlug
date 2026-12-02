import { currentSession, assertOrigin } from "@/lib/session";
import { uploadBytes } from "@socialplug/core";
import { DomainError, serializable } from "@socialplug/core";
export async function POST(request: Request) {
  try {
    if (!(await currentSession()))
      return Response.json({ error: "Connexion requise" }, { status: 401 });
    await assertOrigin();
    if (Number(request.headers.get("content-length")) > 129 * 1024 * 1024)
      return Response.json({ error: "128 Mo maximum" }, { status: 413 });
    const form = await request.formData();
    const file = form.get("file");
    if (!(file instanceof File) || file.size > 128 * 1024 * 1024)
      return Response.json(
        { error: "Média absent ou trop volumineux" },
        { status: 400 },
      );
    const result = await uploadBytes(Buffer.from(await file.arrayBuffer()));
    return Response.json({
      result: serializable({
        id: result.id,
        mime: result.mime,
        size: result.size,
      }),
    });
  } catch (e) {
    return Response.json(
      { error: e instanceof DomainError ? e.message : "Import impossible" },
      { status: 400 },
    );
  }
}
