export interface RelayEnv {
  META_APP_SECRET: string;
  META_VERIFY_TOKEN: string;
  SUPABASE_URL: string;
  SUPABASE_SERVICE_KEY: string;
}
export async function validSignature(
  body: string,
  signature: string | null,
  secret: string,
) {
  if (!signature || !/^sha256=[0-9a-f]{64}$/.test(signature)) return false;
  const key = await crypto.subtle.importKey(
    "raw",
    new TextEncoder().encode(secret),
    { name: "HMAC", hash: "SHA-256" },
    false,
    ["verify"],
  );
  const bytes = new Uint8Array(
    signature
      .slice(7)
      .match(/../g)!
      .map((v) => parseInt(v, 16)),
  );
  return crypto.subtle.verify(
    "HMAC",
    key,
    bytes,
    new TextEncoder().encode(body),
  );
}
export default {
  async fetch(request: Request, env: RelayEnv): Promise<Response> {
    const url = new URL(request.url);
    const response = (
      body: string,
      status = 200,
      headers: Record<string, string> = {},
    ) =>
      new Response(body, {
        status,
        headers: {
          "Cache-Control": "no-store",
          "X-Content-Type-Options": "nosniff",
          "Referrer-Policy": "no-referrer",
          ...headers,
        },
      });
    if (url.pathname === "/webhooks/meta" && request.method === "GET")
      return url.searchParams.get("hub.mode") === "subscribe" &&
        url.searchParams.get("hub.verify_token") === env.META_VERIFY_TOKEN &&
        Boolean(env.META_VERIFY_TOKEN)
        ? response(url.searchParams.get("hub.challenge") ?? "")
        : response("Forbidden", 403);
    if (url.pathname === "/webhooks/meta" && request.method === "POST") {
      if (Number(request.headers.get("content-length") ?? 0) > 1024 * 1024)
        return response("Too large", 413);
      const reader = request.body?.getReader();
      if (!reader) return response("Empty", 400);
      const chunks: Uint8Array[] = [];
      let size = 0;
      try {
        for (;;) {
          const part = await reader.read();
          if (part.done) break;
          size += part.value.length;
          if (size > 1024 * 1024) return response("Too large", 413);
          chunks.push(part.value);
        }
      } finally {
        await reader.cancel();
      }
      const data = new Uint8Array(size);
      let offset = 0;
      for (const chunk of chunks) {
        data.set(chunk, offset);
        offset += chunk.length;
      }
      const body = new TextDecoder().decode(data);
      if (
        !env.META_APP_SECRET ||
        !(await validSignature(
          body,
          request.headers.get("x-hub-signature-256"),
          env.META_APP_SECRET,
        ))
      )
        return response("Forbidden", 403);
      let payload;
      try {
        payload = JSON.parse(body);
      } catch {
        return response("Invalid JSON", 400);
      }
      const digest = await crypto.subtle.digest("SHA-256", data);
      const dedupKey = Array.from(new Uint8Array(digest), (v) =>
        v.toString(16).padStart(2, "0"),
      ).join("");
      const saved = await fetch(
        `${env.SUPABASE_URL}/rest/v1/InboundEvent?on_conflict=dedupKey`,
        {
          method: "POST",
          headers: {
            apikey: env.SUPABASE_SERVICE_KEY,
            Authorization: `Bearer ${env.SUPABASE_SERVICE_KEY}`,
            "Content-Type": "application/json",
            Prefer: "resolution=ignore-duplicates,return=minimal",
          },
          body: JSON.stringify({
            id: crypto.randomUUID(),
            dedupKey,
            source:
              payload.object === "whatsapp_business_account"
                ? "whatsapp"
                : "meta",
            payload,
          }),
        },
      );
      return saved.ok ? response("OK") : response("Storage unavailable", 503);
    }
    if (
      /^\/oauth\/(tiktok|threads)$/.test(url.pathname) &&
      request.method === "GET"
    ) {
      const target = new URL(
        `http://127.0.0.1:3000/oauth/callback/${url.pathname.split("/").at(-1)}`,
      );
      for (const key of ["code", "state", "error", "error_description"])
        if (url.searchParams.has(key))
          target.searchParams.set(key, url.searchParams.get(key)!);
      return response("Redirection vers SocialPlug local…", 302, {
        Location: target.toString(),
      });
    }
    if (["/privacy", "/data-deletion"].includes(url.pathname))
      return response(
        url.pathname === "/privacy"
          ? "SocialPlug est un outil personnel. Les données sociales sont conservées dans la base privée du propriétaire et sur son PC. Aucun partage public de ces données n’est effectué par le relais."
          : "Le propriétaire peut déconnecter ses comptes dans SocialPlug et supprimer leurs données locales. Les données hébergées se suppriment depuis son projet Supabase. Cette page décrit une procédure ; elle ne supprime pas de compte à distance.",
        200,
        { "Content-Type": "text/plain; charset=utf-8" },
      );
    return response("Not found", 404);
  },
};
