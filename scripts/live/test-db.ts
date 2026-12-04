import { PGlite } from "@electric-sql/pglite";
import { PGLiteSocketServer } from "@electric-sql/pglite-socket";
import { readFileSync } from "node:fs";
// Entirely synthetic in-memory PostgreSQL. No dotenv, disk data, or remote DB.
async function main() {
  const db=await PGlite.create();
  await db.exec([readFileSync("prisma/migrations/202611150001_saaf_live/migration.sql","utf8"), readFileSync("prisma/migrations/202612010001_saaf_presenter/migration.sql","utf8"), readFileSync("prisma/migrations/202612040001_live_panels/migration.sql","utf8")].join("\n"));
  const server=new PGLiteSocketServer({db,host:"127.0.0.1",port:Number(process.env.LIVE_TEST_PORT || 55432),maxConnections:1});
  await server.start();
  console.log("Synthetic Live test DB ready at 127.0.0.1:"+(process.env.LIVE_TEST_PORT || "55432")+"; data disappears on stop.");
  console.log("Use DATABASE_URL=postgresql://postgres:postgres@127.0.0.1:"+(process.env.LIVE_TEST_PORT || "55432")+"/saaf_live_test . PGlite is single-connection, not capacity evidence.");
  const stop=async()=>{await server.stop();await db.close();process.exit(0);};
  process.once("SIGINT",stop);process.once("SIGTERM",stop);
}
main().catch(e=>{console.error(e instanceof Error?e.message:"Failed");process.exitCode=1;});
