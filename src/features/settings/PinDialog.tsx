import { useState } from "react";
import "./settings.css";

export function PinDialog({ purpose, onVerify, onCancel }: {
  purpose: string; onVerify: (pin: string) => Promise<boolean>; onCancel: () => void;
}) {
  const [pin, setPin] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  return <form className="highlight-dialog" onSubmit={event => {
    event.preventDefault();
    setBusy(true); setError("");
    void onVerify(pin).then(ok => {
      if (!ok) { setError("PIN verification failed or action was not permitted."); setPin(""); }
    }, () => { setError("Action unavailable."); setPin(""); }).finally(() => setBusy(false));
  }}>
    <h2>{purpose}</h2>
    <label>PIN<input type="password" autoComplete="off" required value={pin} onChange={event => setPin(event.target.value)} /></label>
    <button disabled={busy || !pin}>Verify PIN</button>
    <button type="button" disabled={busy} onClick={onCancel}>Cancel</button>
    {error && <p role="alert">{error}</p>}
  </form>;
}