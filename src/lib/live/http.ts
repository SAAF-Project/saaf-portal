import { NextRequest, NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { LiveError, record } from "./domain";
export async function username() {
  const session = await getServerSession(authOptions);
  const name = (session?.user as {githubUsername?: string})?.githubUsername;
  if (!name) throw new LiveError("Log in om deze bijeenkomst te beheren.", 401);
  return name.toLowerCase();
}
export async function body(request: Request, limit=16384) {
  if (!request.headers.get("content-type")?.startsWith("application/json")) throw new LiveError("Verwacht JSON.", 415);
  if (Number(request.headers.get("content-length")) > limit) throw new LiveError("Verzoek is te groot.", 413);
  const raw = await request.text();
  if (raw.length > limit) throw new LiveError("Verzoek is te groot.", 413);
  try { return record(JSON.parse(raw)); } catch (error) {
    if (error instanceof LiveError) throw error;
    throw new LiveError("Ongeldige JSON.");
  }
}
const audienceErrors: Record<number, string> = {
  400: "Please check your answer and try again.",
  401: "Open the participation link again to join.",
  403: "This action is unavailable. Open the participation link again.",
  404: "We couldn’t find this event. Check the event code.",
  409: "This question or event is no longer open.",
  413: "This submission is too large.",
  415: "This request format is unsupported.",
  429: "Too many requests. Wait a moment and try again.",
};
const audienceUnavailable = "Temporarily unavailable. Please try again. Confirmed answers stay saved.";

export function errorResponse(error: unknown, audience = false) {
  if (error instanceof LiveError) {
    const message = audience ? error.audienceMessage ?? audienceErrors[error.status] ?? audienceUnavailable : error.message;
    return NextResponse.json({ error: message }, { status: error.status, headers: { "Cache-Control": "no-store" } });
  }
  // Do not return DB URLs, token hashes, or provider exceptions.
  console.error("SAAF Live request failed", error instanceof Error ? error.name : "unknown");
  return NextResponse.json({ error: audience ? audienceUnavailable : "Tijdelijk niet beschikbaar. Probeer opnieuw; je bevestigde antwoord blijft bewaard." }, { status: 503, headers: { "Cache-Control": "no-store" } });
}
export function cookieName(code: string) { return "saaf-live-" + code; }
export function guestToken(request: NextRequest, code: string) { return request.cookies.get(cookieName(code))?.value; }
