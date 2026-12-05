import QRCode from "qrcode";
import { liveOrigin } from "@/lib/live/security";
import { errorResponse } from "@/lib/live/http";

export async function GET(request:Request, context:{params:Promise<{code:string}>}) {
  const code = (await context.params).code.toLowerCase();
  if (!/^[a-z0-9-]{4,32}$/.test(code)) return new Response(null,{status:404});
  let origin:string;
  try {origin=liveOrigin(request);} catch (error) {return errorResponse(error, true);}
  const image = await QRCode.toBuffer(origin+"/live/"+code,{
    width:440,margin:4,errorCorrectionLevel:"M",color:{dark:"#2b2c65",light:"#ffffff"},
  });
  return new Response(new Uint8Array(image),{
    headers:{"Content-Type":"image/png","Cache-Control":"no-store","X-Content-Type-Options":"nosniff"},
  });
}
