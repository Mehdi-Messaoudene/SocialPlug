import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../generated/client";
const globalDb = globalThis as unknown as { socialplugDb?: PrismaClient };
export function getDb() {
  if (!process.env.DATABASE_URL) throw new Error("DATABASE_URL manquante : exécutez pnpm run setup:local.");
  if (!globalDb.socialplugDb) {
    globalDb.socialplugDb = new PrismaClient({ adapter: new PrismaPg({ connectionString: process.env.DATABASE_URL, connectionTimeoutMillis: 5000 }) });
  }
  return globalDb.socialplugDb;
}
export type Db = ReturnType<typeof getDb>;
