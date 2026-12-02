import { NextRequest, NextResponse } from "next/server";

export function middleware(request: NextRequest) {
  const host = request.headers.get("host");
  const { pathname, search } = request.nextUrl;
  // MCP et les clients API continuent à utiliser leur transport local actuel.
  if (
    !["GET", "HEAD"].includes(request.method) ||
    !["127.0.0.1:3000", "localhost:3000"].includes(host ?? "") ||
    pathname === "/api" || pathname.startsWith("/api/") ||
    pathname.startsWith("/_next/")
  ) return NextResponse.next();

  const configuredOrigin = process.env.APP_ORIGIN;
  if (!configuredOrigin?.startsWith("https://")) return NextResponse.next();
  const target = new URL(configuredOrigin);
  // Affectation séparée : un chemin commençant par // ne change pas le domaine.
  target.pathname = pathname;
  target.search = search;
  return NextResponse.redirect(target, 307);
}

export const config = {
  matcher: ["/((?!api/|api$|_next/|favicon.ico).*)"],
  runtime: "nodejs",
};
