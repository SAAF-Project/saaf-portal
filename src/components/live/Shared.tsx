"use client";
import { useEffect, useState } from "react";
import QRCode from "qrcode";
import Link from "next/link";
import Image from "next/image";
import type { ReactNode } from "react";
export function Frame({children, sponsor, projector = false, admin = false}: {children: ReactNode; sponsor?: string; projector?: boolean; admin?: boolean}) {
  return <main lang="nl" className={"saaf-live " + (projector ? "live-projector " : "") + (admin ? "live-admin" : "")}><div className="live-wrap"><header className="live-top"><Link className="live-brand" href={admin ? "/admin/live" : "/live"}><Image unoptimized src="/brand/saaf-lockup-ink.png" width={112} height={34} alt="SAAF" style={{height:34,width:"auto"}}/><span style={{fontWeight:400}}>Live</span></Link><span className="live-status"><span className="live-dot"/>Samen onderzoeken. Samen bouwen.</span></header>{children}<footer className="live-footer"><span>Shared Audit Agents Framework</span><span>{sponsor ? "Mede mogelijk gemaakt door " + sponsor : "Inzicht begint met een goede vraag."}</span></footer></div></main>;
}
export function JoinQr({code}: {code: string}) {
  const [src, setSrc] = useState("");
  const [url, setUrl] = useState("");
  useEffect(() => {
    const target = window.location.origin + "/live/" + code;
    QRCode.toDataURL(target, { width: 440, margin: 2, color: { dark: "#2b2c65", light: "#ffffff" }, errorCorrectionLevel: "M" }).then(result => { setSrc(result); setUrl(target); }).catch(() => setSrc(""));
  }, [code]);
  return <div className="live-card" style={{textAlign:"center"}}><div className="live-eyebrow">Doe mee</div>{src && <Image unoptimized width={440} height={440} className="live-qr" src={src} alt={"QR-code voor deelname: " + url}/>}<p className="live-code">{code}</p><Link className="live-muted" href={"/live/" + code}>{url.replace(/^https?:\/\//, "")}</Link><p className="live-muted">Geen account nodig.</p></div>;
}
export type Counts = {value: string; label: string; count: number}[];
export function Chart({counts, total, correct, multiple=false}: {counts: Counts; total: number; correct?: string; multiple?:boolean}) {
  if (!total) return <p className="live-muted">Er zijn geen antwoorden ontvangen.</p>;
  return <div aria-label="Resultaten">{counts.map(c => <div className={"live-chart-row " + (c.value === correct ? "correct" : "")} key={c.value}><div className="live-chart-label"><span>{c.label}{c.value === correct ? " ✓" : ""}</span><strong>{total ? Math.round(c.count / total * 100) : 0}% <small className="live-muted">({c.count})</small></strong></div><div className="live-chart-track"><div className="live-chart-bar" style={{width: (total ? c.count / total * 100 : 0) + "%"}}/></div></div>)}<p className="live-muted">n = {total} antwoorden · {multiple ? "aandeel respondenten per optie. Meerdere keuzes waren mogelijk." : "percentages van de antwoorden op deze vraag"}</p></div>;
}
export class LiveTransportError extends Error {
  constructor(message = "De verbinding is onderbroken. De serverstatus moet opnieuw worden gecontroleerd.") {
    super(message);
    this.name = "LiveTransportError";
  }
}
export async function api<T>(url: string, body?: unknown): Promise<T> {
  const controller = new AbortController();
  const timer = setTimeout(() => controller.abort(), 15000);
  try {
    let response: Response;
    try {
      response = await fetch(url, {
        ...(body === undefined ? { cache: "no-store" as const } : { method: "POST", headers: { "Content-Type": "application/json" }, body: JSON.stringify(body) }),
        signal: controller.signal,
      });
    } catch {
      throw new LiveTransportError();
    }
    let data;
    try { data = await response.json(); }
    catch { throw new LiveTransportError("Geen leesbare serverbevestiging ontvangen. We controleren de status opnieuw."); }
    if (response.status >= 500) throw new LiveTransportError(data.error || "De serverbevestiging is onzeker.");
    if (!response.ok) throw new Error(data.error || "Deze handeling is niet gelukt.");
    return data;
  } finally {
    clearTimeout(timer);
  }
}
