import { Audience } from "@/components/live/Audience";
export default async function Page({params}: {params: Promise<{code: string}>}) { const {code} = await params; return <Audience code={code.toLowerCase()} projector/>; }
