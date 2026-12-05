"use client";
import { useState } from "react";
import { Frame } from "@/components/live/Shared";
export default function Page() {
  const [code, setCode] = useState("");
  const [error, setError] = useState(false);
  return <Frame><div className="live-join">
    <h1 className="live-title">Join the live questions</h1>
    <p className="live-subtitle">Enter the event code shown on the screen.</p>
    <form noValidate onSubmit={e => {
      e.preventDefault();
      const eventCode = code.trim().toLowerCase();
      if (!/^[a-z0-9-]{4,32}$/.test(eventCode)) {
        setError(true);
        return;
      }
      window.location.href = "/live/" + eventCode;
    }}>
      <label className="live-field">Event code
        <input autoComplete="off" autoCapitalize="off" spellCheck={false} required aria-invalid={error}
          aria-describedby={error ? "live-code-error" : undefined}
          value={code} onChange={e => { setCode(e.target.value); setError(false); }} />
      </label>
      {error && <p id="live-code-error" role="alert" className="live-note live-error">Enter an event code with 4 to 32 letters, numbers or hyphens.</p>}
      <button className="live-button">Join</button>
    </form>
    <p className="live-muted">No account needed.</p>
  </div></Frame>;
}
