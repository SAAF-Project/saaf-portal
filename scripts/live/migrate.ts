import { readFileSync } from "node:fs";
import { PrismaPg } from "@prisma/adapter-pg";
import { PrismaClient } from "../../src/generated/prisma/client";
import { isolatedDatabaseUrl } from "./safe-db";
async function main() {
  const prisma = new PrismaClient({adapter:new PrismaPg({connectionString:isolatedDatabaseUrl()})});
  try {
    const sql=[readFileSync("prisma/migrations/202611150001_saaf_live/migration.sql","utf8"), readFileSync("prisma/migrations/202612010001_saaf_presenter/migration.sql","utf8"), readFileSync("prisma/migrations/202612040001_live_panels/migration.sql","utf8")].join("\n");
    await prisma.$transaction(async tx=>{for(const statement of sql.split(/;\s*(?:\n|$)/).filter(s=>s.trim()))await tx.$executeRawUnsafe(statement);});
    console.log("Live tables created in explicitly selected local test database.");
  } finally {await prisma.$disconnect();}
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Migration failed");process.exitCode=1;});
