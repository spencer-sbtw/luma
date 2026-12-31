import { useEffect, useState } from "react";
import { highlightSetPin, highlightVerify, type HighlightStatus } from "../../shared/highlight";
import { validateNetwork, type NetworkSettings } from "./network";
import "./settings.css";

export function NetworkPanel({ value, onSave, status, onStatus, outputBusy }: {
  value: NetworkSettings; onSave: (value: NetworkSettings) => void;
  status: HighlightStatus; onStatus: (value: HighlightStatus) => void; outputBusy: boolean;
}) {
  const [draft, setDraft] = useState(value);
  const [error, setError] = useState("");
  const [notice, setNotice] = useState("");
  const [currentPin, setCurrentPin] = useState("");
  const [newPin, setNewPin] = useState("");
  const [confirmPin, setConfirmPin] = useState("");
  const [revealed, setRevealed] = useState(false);
  const [busy, setBusy] = useState(false);
  useEffect(() => {
    if (!revealed) return;
    const timer = window.setTimeout(() => { setRevealed(false); setCurrentPin(""); }, 15000);
    return () => window.clearTimeout(timer);
  }, [revealed]);
  function update(key: keyof NetworkSettings, next: string | number | boolean) { setDraft(value => ({ ...value, [key]: next })); }
  async function savePin() {
    setError(""); setNotice(""); setRevealed(false);
    if (newPin !== confirmPin || !/^\d{6,12}$/.test(newPin)) { setError("Enter matching PINs of 6–12 digits."); return; }
    setBusy(true);
    try { onStatus(await highlightSetPin(status.configured ? currentPin : undefined, newPin)); setNotice("PIN saved."); }
    catch { setError("PIN could not be saved. Check the current PIN and PIN requirements."); }
    finally { setBusy(false); setCurrentPin(""); setNewPin(""); setConfirmPin(""); }
  }
  async function verify() {
    setError(""); setRevealed(false); setBusy(true);
    try { if (await highlightVerify(currentPin)) setRevealed(true); else { setError("PIN not verified."); setCurrentPin(""); } }
    catch { setError("PIN could not be verified."); setCurrentPin(""); }
    finally { setBusy(false); }
  }
  return <section className="network-settings" aria-label="Network settings">
    <form onSubmit={event => {
      event.preventDefault(); setError(""); setNotice("");
      const v = { ...draft, multicastInterface: draft.multicastInterface.trim(), outputInterface: draft.outputInterface.trim(), destination: draft.destination.trim().toLowerCase() };
      const invalid = validateNetwork(v);
      if (invalid) { setError(invalid); return; }
      onSave(v); setDraft(v); setNotice("Network settings saved. Output remains disarmed.");
    }}>
      <h2>Receive</h2>
      <label>Receive mode<select value={draft.multicast ? "multicast" : "unicast"} disabled={outputBusy} onChange={e => update("multicast", e.target.value === "multicast")}>
        <option value="unicast">Unicast only</option><option value="multicast">Multicast + unicast</option>
      </select></label>
      <label>Receive interface (local IPv4)<input value={draft.multicastInterface} disabled={outputBusy} placeholder="Auto" onChange={e => update("multicastInterface", e.target.value)} /></label>
      <h2>Send</h2>
      <label>Output interface (local IPv4)<input value={draft.outputInterface} disabled={outputBusy} placeholder="Explicit adapter IPv4" onChange={e => update("outputInterface", e.target.value)} /></label>
      <label>Destination<input value={draft.destination} disabled={outputBusy} onChange={e => update("destination", e.target.value)} /></label>
      <label>Priority<input type="number" min="0" max="200" value={draft.priority} disabled={outputBusy} onChange={e => update("priority", Number(e.target.value))} /></label>
      <p>Network settings never arm output. Disarm all live output before changing these values.</p>
      <button disabled={outputBusy}>Save network settings</button>
    </form>
    <h2>Highlight PIN</h2>
    <p>Highlight is live lighting output, may override the whole selected universe by priority, and expires after 120 seconds without a new selection. Only arm on an isolated, safe lighting network.</p>
    {status.configured && <label>Current PIN<input type={revealed ? "text" : "password"} autoComplete="off" value={currentPin} onChange={e => { setRevealed(false); setCurrentPin(e.target.value); }} /></label>}
    {status.configured && <button disabled={busy || !currentPin} onClick={() => { if (revealed) { setRevealed(false); setCurrentPin(""); } else void verify(); }}>{revealed ? "Hide verified PIN" : "Verify and view PIN"}</button>}
    <label>New PIN<input type="password" autoComplete="new-password" value={newPin} onChange={e => setNewPin(e.target.value)} /></label>
    <label>Confirm PIN<input type="password" autoComplete="new-password" value={confirmPin} onChange={e => setConfirmPin(e.target.value)} /></label>
    <button disabled={busy || outputBusy || (status.configured && !currentPin)} onClick={() => void savePin()}>{status.configured ? "Change PIN" : "Set PIN"}</button>
    {error && <p role="alert">{error}</p>}{notice && <p role="status">{notice}</p>}
  </section>;
}