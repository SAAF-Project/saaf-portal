import { defineConfig } from "prisma/config";
// Explicit rehearsal-only configuration. Never load .env.production.local.
const url = process.env.LIVE_TEST_DATABASE_URL;
if (!url) throw new Error("Set LIVE_TEST_DATABASE_URL to a local isolated rehearsal database.");
const parsed = new URL(url);
if (!["localhost", "127.0.0.1", "[::1]"].includes(parsed.hostname) || !/^\/saaf_live_test(?:_[a-z0-9]+)?$/.test(parsed.pathname)) {
  throw new Error("Refusing non-local/non-test database. Production migration is a separate reviewed deployment step.");
}
export default defineConfig({ schema: "prisma/schema.prisma", datasource: { url } });
