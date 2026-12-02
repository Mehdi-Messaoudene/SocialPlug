import type { NextConfig } from "next";
import { config } from "dotenv";
import path from "node:path";
config({ path: path.resolve(__dirname, "../../.env"), quiet: true });
process.env.SOCIALPLUG_ROOT=path.resolve(__dirname,"../..");
const nextConfig: NextConfig = {
  transpilePackages: ["@socialplug/core", "@socialplug/shared", "@socialplug/db", "@socialplug/mcp"],
  serverExternalPackages: ["pg", "pg-boss", "@prisma/client", "@prisma/adapter-pg", "node-notifier"],
  poweredByHeader: false,
  async headers() { return [{ source: "/:path*", headers: [
    { key: "X-Content-Type-Options", value: "nosniff" },
    { key: "X-Frame-Options", value: "DENY" },
    { key: "Referrer-Policy", value: "no-referrer" },
    { key: "Cache-Control", value: "no-store" }
  ] }, { source: "/sw.js", headers: [
    { key: "Cache-Control", value: "no-store, max-age=0" },
    { key: "Service-Worker-Allowed", value: "/" }
  ] }]; }
};
export default nextConfig;
