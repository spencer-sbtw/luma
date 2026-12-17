import { useEffect, useState } from "react";
import { z } from "zod";
import { framesSchema } from "../domain/frames";
import { SceneConsole } from "../features/scenes/SceneConsole";
import { FixturePlot } from "../features/plot/FixturePlot";

const plotSchema = z.object({
  markers: z.array(z.object({
    name: z.string(), universe: z.number(), address: z.number(),
    x: z.number(), y: z.number(), footprint: z.number(),
    channels: z.record(z.string(), z.number()),
  })).max(256),
  frames: framesSchema,
});

function MonitorPlot({ token }: { token: string }) {
  const [plot, update] = useState<z.infer<typeof plotSchema>>();
  const [selectedId, onSelect] = useState<string | null>(null);
  useEffect(() => {
    let closed = false;
    let timer: number;
    async function refresh() {
      try {
        const response = await fetch("/api/v1/plot", {
          headers: { Authorization: "Bearer " + token }, redirect: "error",
          cache: "no-store", signal: AbortSignal.timeout(1500),
        });
        if (!response.ok) throw new Error();
        const next = plotSchema.parse(await response.json());
        if (!closed) update(next);
      } catch {
        if (!closed) update(undefined);
      }
      if (!closed) timer = window.setTimeout(refresh, 200);
    }
    void refresh();
    return () => { closed = true; window.clearTimeout(timer); };
  }, [token]);
  if (!plot) return <p role="status">Waiting for desktop monitor…</p>;
  const fixtures = plot.markers.map((marker, i) => ({
    ...marker, id: String(i), modeId: String(i), profileId: String(i),
  }));
  const library = fixtures.map(f => ({ id: f.id, name: f.name, modes: [f] }));
  return <FixturePlot fixtures={fixtures} library={library} frames={plot.frames}
    selectedId={selectedId} onSelect={onSelect} readOnly onChange={() => {}} />;
}

export function Browser() {
  const [token, setToken] = useState("");
  return <>
    <header><strong className="brand">Luma</strong><span>Local web console</span></header>
    <SceneConsole browser onToken={setToken} />
    {token && <div className="browser-plot"><MonitorPlot token={token} /></div>}
  </>;
}
