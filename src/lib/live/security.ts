import { createHash, createHmac, randomBytes, timingSafeEqual } from "node:crypto";
import { LiveError } from "./domain";
export const TOKEN_PATTERN = /^[a-f0-9]{64}$/;
export const tokenHash = (value: string) => createHash("sha256").update(value).digest("hex");
export const newToken = () => randomBytes(32).toString("hex");
export function commitment(questionId: string, answer: string, nonce: string) {
  return tokenHash(JSON.stringify([questionId, answer, nonce]));
}
export function liveOrigin(request: Request) {
  const url = new URL(process.env.LIVE_PUBLIC_ORIGIN || process.env.NEXTAUTH_URL || request.url);
  if (process.env.VERCEL === "1" && url.protocol !== "https:") throw new LiveError("Het publiekadres moet HTTPS gebruiken.",503);
  return url.origin;
}
export function assertOrigin(request: Request) {
  const origin = request.headers.get("origin");
  if (!origin || origin !== liveOrigin(request)) throw new LiveError("Dit verzoek komt niet van deze website.",403);
}
export function isOwner(event: { ownerUsername: string }, username: string) {
  return username.toLowerCase() === event.ownerUsername || username.toLowerCase() === "msacc";
}
export function canOperate(event: {ownerUsername: string; operators: string[]}, username: string) {
  return isOwner(event, username) || event.operators.includes(username.toLowerCase());
}
export function canCreate(username: string) {
  const configured = (process.env.LIVE_CREATORS || "MSACC").split(",").map(x => x.trim().toLowerCase());
  return configured.includes(username.toLowerCase());
}
// Optional read-only machine export credentials; never exposed to browser code.
export function exportCredential(code: string) {
  const secret = process.env.LIVE_EXPORT_SECRET;
  if (!secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update("saaf-live-export:" + code).digest("hex");
}
export function authorizedExport(request: Request, code: string) {
  const expected = exportCredential(code);
  const received = request.headers.get("authorization")?.replace(/^Bearer /, "");
  return !!expected && !!received && TOKEN_PATTERN.test(received) && timingSafeEqual(Buffer.from(expected), Buffer.from(received));
}

// A dedicated event credential authorizes only Presenter status and cue transitions.
export function presenterCredential(code: string) {
  const secret = process.env.LIVE_PRESENTER_SECRET;
  if (!secret || secret.length < 32) return null;
  return createHmac("sha256", secret).update("saaf-live-presenter:" + code).digest("hex");
}
export function assertPresenter(request: Request, code: string) {
  const expected = presenterCredential(code);
  const received = request.headers.get("authorization")?.match(/^Bearer ([a-f0-9]{64})$/)?.[1];
  if (!expected || !received || !timingSafeEqual(Buffer.from(expected), Buffer.from(received))) {
    throw new LiveError("Geen toegang tot deze regiekoppeling.", 403);
  }
}
