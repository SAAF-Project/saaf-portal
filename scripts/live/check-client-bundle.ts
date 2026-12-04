import { existsSync, readFileSync, readdirSync } from "node:fs";
import { join } from "node:path";
import seed from "../../src/lib/live/symposium-seed.json";

const roots = [
  ".next/output/static/_next/static/chunks",
  ".vercel/output/static/_next/static/chunks",
  ".next/static/chunks",
];
if (process.env.VERCEL === "1") roots.unshift("/vercel/output/static/_next/static/chunks");

function clientScripts(directory: string): string[] {
  return readdirSync(directory, { withFileTypes: true }).flatMap((entry) => {
    const path = join(directory, entry.name);
    if (entry.isDirectory()) return clientScripts(path);
    return /\.(?:js|mjs)$/.test(entry.name) ? [path] : [];
  });
}

const bundles = roots.filter((root) => existsSync(root)).flatMap(clientScripts);
if (!bundles.length) {
  throw new Error(`No browser bundles to check in: ${roots.join(", ")}`);
}

const questionTexts = seed.questions.flatMap(({ text }) => [text, JSON.stringify(text).slice(1, -1)]);
const leaks = bundles.filter((path) => {
  const bundle = readFileSync(path, "utf8");
  return questionTexts.some((question) => bundle.includes(question));
});

if (leaks.length) {
  throw new Error(`Private symposium question bank found in browser bundle: ${leaks.join(", ")}`);
}
console.log(`Client bundle guard passed: scanned ${bundles.length} browser bundles.`);
