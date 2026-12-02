import { createHash, timingSafeEqual } from "node:crypto";
import { WebStandardStreamableHTTPServerTransport } from "@modelcontextprotocol/sdk/server/webStandardStreamableHttp.js";
import { createMcpServer } from "@socialplug/mcp";
export const runtime = "nodejs";
export const dynamic = "force-dynamic";
export async function POST(request: Request) {
  const hash = (v: string) => createHash("sha256").update(v).digest();
  const secret = process.env.MCP_TOKEN;
  if (
    !secret ||
    !timingSafeEqual(
      hash(request.headers.get("authorization") ?? ""),
      hash(`Bearer ${secret}`),
    )
  )
    return Response.json({ error: "UNAUTHORIZED" }, { status: 401 });
  if (
    request.headers.get("origin") &&
    request.headers.get("origin") !==
      (process.env.APP_ORIGIN ?? "http://127.0.0.1:3000")
  )
    return Response.json({ error: "ORIGIN_DENIED" }, { status: 403 });
  const raw = await request.text();
  if (Buffer.byteLength(raw) > 256 * 1024)
    return Response.json({ error: "TOO_LARGE" }, { status: 413 });
  let parsed;
  try {
    parsed = JSON.parse(raw);
  } catch {
    return Response.json({ error: "INVALID_JSON" }, { status: 400 });
  }
  const server = createMcpServer();
  const transport = new WebStandardStreamableHTTPServerTransport({
    sessionIdGenerator: undefined,
    enableJsonResponse: true,
  });
  await server.connect(transport);
  try {
    const result = await transport.handleRequest(request, {
      parsedBody: parsed,
    });
    const bytes = await result.arrayBuffer();
    return new Response(bytes, {
      status: result.status,
      headers: result.headers,
    });
  } finally {
    await server.close();
  }
}
export async function GET() {
  return new Response(null, { status: 405, headers: { Allow: "POST" } });
}
