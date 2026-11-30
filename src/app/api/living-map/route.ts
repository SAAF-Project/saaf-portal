import { NextResponse } from "next/server";
import { getServerSession } from "next-auth";
import { authOptions } from "@/lib/auth";
import { loadLivingMap } from "@/lib/living-map";

// The first call after a restart reads the agent.yaml of every agent repo (six at a time); give it room.
export const maxDuration = 30;

// Data for the Living Map view of SAAF Visualised: the public map.json joined with each agent's own agent.yaml, which
// carries the mandate. Signed-in members only, never cached by a shared cache: the answer holds what the public map
// leaves out on purpose.
export async function GET() {
  const session = await getServerSession(authOptions);
  if (!session) return NextResponse.json({ error: "Unauthorized" }, { status: 401 });
  const payload = await loadLivingMap();
  return NextResponse.json(payload, { headers: { "Cache-Control": "private, no-store" } });
}
