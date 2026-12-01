export function isolatedDatabaseUrl(value = process.env.LIVE_TEST_DATABASE_URL) {
  if (!value) throw new Error("LIVE_TEST_DATABASE_URL is required; production environment is never loaded.");
  const url = new URL(value);
  if (!["localhost", "127.0.0.1", "[::1]"].includes(url.hostname) || !/^\/saaf_live_test(?:_[a-z0-9]+)?$/.test(url.pathname)) throw new Error("Refusing database outside local saaf_live_test namespace.");
  return value;
}
