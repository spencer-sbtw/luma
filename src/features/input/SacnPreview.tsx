import { useState } from "react";
import { maxUniverse } from "../../domain/fixtures";
import { maxUniverses, staleMs, type Frame, type Input } from "../../domain/frames";
import { useSacnSources } from "./useSacnSources";
import "./sacnPreview.css";

/** Preserve the normal ordering unless the selected preview needs a monitor slot. */
export function previewUniverseKey(patched: readonly number[], preview: number | null) {
  if (preview === null || patched.slice(0, maxUniverses).includes(preview)) return patched.join(",");
  return [preview, ...patched.filter(universe => universe !== preview)].join(",");
}

export function SacnPreview({ universe, onUniverse, frames, onClose, multicast, onMulticast, readSources }: {
  universe: number;
  onUniverse: (universe: number) => void;
  frames: readonly Frame[];
  onClose: () => void;
  multicast: boolean;
  onMulticast: (multicast: boolean) => void;
  readSources?: Input["sources"];
}) {
  const [draft, setDraft] = useState<string | null>(null);
  const [error, setError] = useState("");
  const [pin, setPin] = useState<{ universe: number; cid: string } | null>(null);
  const sources = useSacnSources(readSources, universe);
  const pinned = pin?.universe === universe ? pin.cid : "";
  const frame = pinned ? sources.find(source => source.cid === pinned)
    : frames.find(item => item.universe === universe && item.ageMs < staleMs);
  function choose(next: number) {
    if (!Number.isInteger(next) || next < 1 || next > maxUniverse) {
      setError("Enter a whole universe number from 1 to 63999.");
      return;
    }
    onUniverse(next);
    setDraft(null);
    setError("");
  }

  return <section className="sacn-preview" aria-label="sACN preview">
    <div className="sacn-preview-title">
      <h2>sACN preview</h2><button type="button" onClick={onClose}>Close preview</button>
    </div>
    <label>Receive mode
      <select value={multicast ? "multicast" : "unicast"}
        onChange={event => onMulticast(event.target.value === "multicast")}>
        <option value="unicast">Unicast only</option>
        <option value="multicast">Multicast + unicast</option>
      </select>
    </label>
    <form onSubmit={event => {
      event.preventDefault();
      choose(draft === null ? universe : Number(draft));
    }} noValidate>
      <button type="button" aria-label="Previous universe" disabled={universe <= 1} onClick={() => choose(universe - 1)}>−</button>
      <label>Preview universe
        <input type="number" inputMode="numeric" min="1" max={maxUniverse} step="1"
          value={draft ?? universe} onChange={event => { setDraft(event.target.value); setError(""); }} />
      </label>
      <button type="button" aria-label="Next universe" disabled={universe >= maxUniverse} onClick={() => choose(universe + 1)}>+</button>
      <button type="submit">View</button>
    </form>
    {readSources && <div className="sacn-senders">
      <label>Displayed sender
        <select value={pinned} onChange={event => setPin(
          event.target.value ? { universe, cid: event.target.value } : null
        )}>
          <option value="">Auto (highest priority)</option>
          {pinned && !sources.some(source => source.cid === pinned) &&
            <option value={pinned}>Pinned sender offline</option>}
          {sources.map(source => <option key={source.cid} value={source.cid}>
            {source.name || "Unnamed sender"} / {source.ip ?? "unknown IP"} / priority {source.priority}
          </option>)}
        </select>
      </label>
      <ul aria-label="Active sACN senders">
        {sources.map(source => <li key={source.cid}>
          {source.name || "Unnamed sender"} / {source.ip ?? "unknown IP"} / priority {source.priority}
          {source.automatic ? " (Auto)" : ""}
        </li>)}
      </ul>
      {sources.length === 0 && <p>No active senders detected on universe {universe}.</p>}
      <small>Up to eight active senders. A pin only changes this preview.</small>
    </div>}
    {error && <p role="alert">{error}</p>}
    <p role="status">Universe {universe}: {frame?.slots.length
      ? "receiving " + frame.slots.length + " slots" : "no current signal"}. Receive-only.</p>
    {frame && frame.slots.length > 0 && <ol className="sacn-slots" aria-label="DMX slots">
      {Array.from({ length: 512 }, (_, index) => {
        const value = frame.slots[index];
        return <li key={index}><small>{index + 1}</small> <span>{value ?? "—"}</span></li>;
      })}
    </ol>}
  </section>;
}
