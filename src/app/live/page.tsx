"use client";
import { useState } from "react";
import { Frame } from "@/components/live/Shared";
export default function Page() {
  const [code, setCode] = useState("");
  return <Frame><div className="live-join"><div className="live-eyebrow">Welkom bij SAAF Live</div><h1 className="live-title">Een zaal vol perspectieven.</h1><p className="live-subtitle">Doe mee aan de peiling of speel met de zaal tegen AI. Vul de code van het scherm in.</p><form onSubmit={e => { e.preventDefault(); window.location.href = "/live/" + encodeURIComponent(code.toLowerCase().trim()); }}><label className="live-field">Eventcode<input autoComplete="off" autoCapitalize="off" required pattern="[a-zA-Z0-9-]{4,32}" value={code} onChange={e => setCode(e.target.value)} placeholder="saaf-8dec"/></label><button className="live-button">Deelnemen →</button></form><p className="live-muted">Geen account nodig. Je naam en e-mail worden niet gevraagd.</p></div></Frame>;
}
