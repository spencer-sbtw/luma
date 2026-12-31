import { DeviceDot, type PlotDevice } from "./DeviceDot";
import { usePlotSelection } from "./usePlotSelection";
import { useMarkerSizes } from "./useMarkerSizes";
import { useRef } from "react";
import type { Fixture } from "../../domain/fixtures";
import type { OfflineNode } from "../../domain/offlineNodes";
import { fixtureMarkers, FixtureLight, FixtureDetails, type LivePlot } from "./FixtureLight";
import "./plot.css";

type Props = LivePlot & {
  devices?: readonly PlotDevice[];
  onMoveDevices?: (updates: Record<string, { x: number; y: number }>) => void;
  readOnly?: boolean;
  nodes?: readonly OfflineNode[];
  onChange: (fixtures: Fixture[]) => void;
};

export function FixturePlot({ readOnly, fixtures, frames, selectedId, onSelect, onChange, library, nodes = [], devices = [], onMoveDevices }: Props) {
  const plane = useRef<HTMLDivElement>(null);
  const sizes = useMarkerSizes();
  const markers = fixtureMarkers(fixtures, frames, library);
  const items = [
    ...markers.map(marker => ({ target: marker.fixture, marker, label: marker.label })),
    ...devices.map(target => ({ target, marker: null, label: [target.name, target.detail].filter(Boolean).join(", ") })),
  ];
  const selection = usePlotSelection({
    surface: plane, active: selectedId, select: onSelect, step: 0.01, readOnly,
    items: items.filter(item => item.marker || onMoveDevices).map(({ target }) => ({
      id: target.id, x: target.x / 100, y: target.y / 100,
    })),
    commit(points) {
      const moved = new Map(points.map(point => [point.id, point]));
      const percent = (value: number) => Math.round(value * 1000000) / 10000;
      const position = (value: number) => points.length === 1
        ? Math.min(95, Math.max(5, percent(value))) : percent(value);
      if (fixtures.some(f => moved.has(f.id))) {
        onChange(fixtures.map(f => {
          const point = moved.get(f.id);
          return point ? { ...f, x: position(point.x), y: position(point.y) } : f;
        }));
      }
      const updates: Record<string, { x: number; y: number }> = {};
      for (const node of devices) {
        const point = moved.get(node.id);
        if (point) updates[node.id] = { x: percent(point.x), y: percent(point.y) };
      }
      if (Object.keys(updates).length) onMoveDevices?.(updates);
    },
  });
  const selected = markers.find(marker => marker.fixture.id === selectedId);

  return (
    <section className="fixture-plot" aria-label="Venue plan">
      <h2>Venue plan <span>{items.length}</span></h2>
      {nodes.length > 0 && <NodeSummary nodes={nodes} />}
      <p>{readOnly ? "Read-only fixture positions · Select a marker to inspect levels." : items.length ? "Drag a box or Shift-click to select. Right-click to arrange."
        : "Add fixtures in the patch editor or choose File > Import to load a PDF plan."}</p>
      {!readOnly && items.length > 0 && <p>Save the project to keep grid positions.</p>}
      {sizes.controls}
      <div className="plot-field" {...selection.field}>
        {selection.controls}
        <div className="plot-plane" ref={plane}>
          {selection.box}
          {items.map(({ target, marker, label }) => {
            const locked = readOnly || (!marker && !onMoveDevices);
            return (
              <button
                key={target.id}
                type="button"
                className={marker ? "plot-marker" : "plot-marker device"}
                {...selection.marker(target.id, locked)}
                aria-label={label}
                title={label}
                data-compact={sizes.markerProps(marker ? "fixture" : "device")["data-compact"]}
                style={{ ...sizes.markerProps(marker ? "fixture" : "device").style, left: `${target.x}%`, top: `${target.y}%` }}
              >
                {marker ? <FixtureLight marker={marker} /> : <DeviceDot name={target.name} detail={"detail" in target ? target.detail : undefined} />}
              </button>
            );
          })}
        </div>
      </div>
      {selected && <FixtureDetails marker={selected} />}
    </section>
  );
}

function NodeSummary({ nodes }: { nodes: readonly OfflineNode[] }) {
  return (
    <p className="plot-node-summary" aria-label="Imported nodes">
      {nodes.map(node => (
        <span key={node.id}>{node.name} · {node.ports.length} ports</span>
      ))}
    </p>
  );
}
