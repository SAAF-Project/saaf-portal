import { errorResponse, username } from "@/lib/live/http";
import { LiveError } from "@/lib/live/domain";
import { exportCredential } from "@/lib/live/security";
import { adminSnapshot } from "@/lib/live/service";

export async function GET(_request:Request, context:{params:Promise<{id:string}>}) {
  try {
    const {event,is_owner} = await adminSnapshot((await context.params).id,await username());
    if (!is_owner) throw new LiveError("Alleen de eigenaar kan het exporttoken downloaden.",403);
    const token = exportCredential(event.code);
    if (!token) throw new LiveError("De filmkoppeling is nog niet ingesteld.",404);
    return new Response(token+"\n",{headers:{
      "Content-Type":"text/plain; charset=utf-8","Cache-Control":"no-store",
      "Content-Disposition":'attachment; filename="live-export-token"',"X-Content-Type-Options":"nosniff",
    }});
  } catch (error) { return errorResponse(error); }
}
