import { PrismaClient } from "@/generated/prisma/client";
import { PrismaPg } from "@prisma/adapter-pg";

const clients = globalThis as unknown as { prisma?: PrismaClient; livePrisma?: PrismaClient };

function client(connectionString: string | undefined, variable: string, pool: string | undefined) {
  if (!connectionString) throw new Error(variable + " environment variable is not set");
  const max = Number(pool || 5);
  if (!Number.isInteger(max) || max < 1 || max > 20) throw new Error("Database pool size must be between 1 and 20");
  return new PrismaClient({adapter:new PrismaPg({connectionString,max,connectionTimeoutMillis:10000})});
}

export function getPrisma(): PrismaClient {
  return clients.prisma ??= client(process.env.DATABASE_URL,"DATABASE_URL",process.env.DATABASE_POOL_MAX ?? "3");
}

export function getLivePrisma(): PrismaClient {
  const dedicated = process.env.LIVE_DATABASE_URL;
  // A branch preview must never silently connect Live to the production portal database.
  if (!dedicated && process.env.VERCEL_ENV !== "preview") return getPrisma();
  return clients.livePrisma ??= client(dedicated,"LIVE_DATABASE_URL",process.env.LIVE_DATABASE_POOL_MAX);
}
