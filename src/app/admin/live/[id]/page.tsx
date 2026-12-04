import { LiveHost } from "@/components/live/Admin";
export default async function Page({params}: {params:Promise<{id:string}>}) { return <LiveHost id={(await params).id}/>; }
