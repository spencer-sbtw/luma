import { useCallback, useEffect, useMemo, useState } from "react";
import { browserFixtures, venueLevelsSchema, venueSnapshotSchema, type BrowserVenue } from "../domain/browserVenue";
import type { Frame } from "../domain/frames";
import { connectFromLink } from "../shared/scenes";
import "../features/scenes/scenes.css";
import { FixturePlot } from "../features/plot/FixturePlot";
import { PdfPlanPlot } from "../features/plot/PdfPlanPlot";

export function MonitorPlot({ token, onDenied }: { token: string; onDenied?: () => void }) {
  const [plot, update] = useState<{ layout: BrowserVenue; frames: Frame[] }>();
  const [selectedId, onSelect] = useState<string | null>(null);
  const [unavailable, setUnavailable] = useState(false);
  const assets = useMemo(() => ({
    async readPdf(assetId: string) {
      const response = await fetch("/api/v1/plan/" + encodeURIComponent(assetId), {
        headers: { Authorization: "Bearer " + token }, redirect: "error",
        cache: "no-store", signal: AbortSignal.timeout(8000),
      });
      if (!response.ok || response.headers.get("content-type") !== "application/pdf") {
        throw new Error("The selected local PDF is unavailable.");
      }
      return new Uint8Array(await response.arrayBuffer());
    },
  }), [token]);
  useEffect(() => {
    let closed = false;
    let timer: number;
    let venue: ReturnType<typeof venueSnapshotSchema.parse> | undefined;
    const abort = new AbortController();
    async function read(path: string) {
      const response = await fetch(path, {
        headers: { Authorization: "Bearer " + token }, redirect: "error",
        cache: "no-store", signal: AbortSignal.any([abort.signal, AbortSignal.timeout(1500)]),
      });
      if (!closed && (response.status === 401 || response.status === 403)) onDenied?.();
      if (!response.ok) throw new Error("Venue response unavailable.");
      return await response.json() as unknown;
    }
    async function refresh() {
      try {
        const levels = venueLevelsSchema.parse(await read("/api/v1/levels"));
        if (closed) return;
        if (venue?.revision !== levels.revision) {
          venue = venueSnapshotSchema.parse(await read("/api/v1/venue"));
        }
        if (!closed) {
          update({ layout: venue.layout, frames: levels.frames });
          setUnavailable(false);
        }
      } catch {
        if (!closed) {
          setUnavailable(true);
          // Preserve the plan during a brief outage, but do not show stale levels.
          update(current => current ? { layout: current.layout, frames: [] } : undefined);
        }
      }
      if (!closed) timer = window.setTimeout(refresh, 200);
    }
    void refresh();
    return () => { closed = true; abort.abort(); window.clearTimeout(timer); };
  }, [token, onDenied]);
  const currentLayout = plot?.layout;
  const presentation = useMemo(() => currentLayout ? browserFixtures(currentLayout) : null, [currentLayout]);
  if (!plot || !presentation) return <p role="status">Waiting for desktop monitor.</p>;
  const { layout, frames } = plot;
  return <>
    {unavailable && <p role="status">Desktop monitor unavailable. Live levels cleared.</p>}
    {layout.page
      ? <PdfPlanPlot readOnly {...presentation} frames={frames} page={layout.page} assets={assets}
        placements={layout.placements} onPlacementsChanged={() => {}} selectedId={selectedId} onSelect={onSelect}
        labels={layout.devices.map(node => ({ target: { kind: "device", id: node.id }, label: node.name,
          detail: node.detail ?? undefined, markerSize: node.markerSize }))} />
      : <FixturePlot readOnly {...presentation} frames={frames}
        devices={layout.devices.map(node => ({ ...node, detail: node.detail ?? undefined, markerSize: node.markerSize }))}
        selectedId={selectedId} onSelect={onSelect} onChange={() => {}} />}
  </>;
}

export function Browser() {
  const [token, setToken] = useState("");
  const [error, setError] = useState("");
  const deny = useCallback(() => {
    setToken("");
    setError("Access denied. Copy a new link on the desktop or enter the current session token.");
  }, []);
  useEffect(() => {
    void connectFromLink().then(next => {
      if (next) setToken(current => current || next);
    }, () => setError("Could not use this link. Copy a new link or enter the token manually."));
  }, []);
  return <>
    <header><strong className="brand">Luma</strong><span>Local venue monitor</span></header>
    <section className="scene-console standalone" aria-label="Browser access">
      {token ? <div><strong>Read-only venue monitor</strong>
        <button onClick={() => { setToken(""); setError(""); }}>Disconnect</button>
      </div> : <form onSubmit={event => {
        event.preventDefault();
        setError("");
        setToken(String(new FormData(event.currentTarget).get("token")).trim());
      }}>
        <label>Session token<input type="password" name="token" autoComplete="off" required /></label>
        <button>Connect</button>
      </form>}
      {error && <p role="alert">{error}</p>}
    </section>
    {token && <div className="browser-plot"><MonitorPlot key={token} token={token} onDenied={deny} /></div>}
  </>;
}
