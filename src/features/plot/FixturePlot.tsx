import { useRef } from "react";
import type { Fixture } from "../../domain/fixtures";
import type { OfflineNode } from "../../domain/offlineNodes";
import { fixtureMarkers, FixtureLight, FixtureDetails, type LivePlot } from "./FixtureLight";
import "./plot.css";

type Props = LivePlot & {
  readOnly?: boolean;
  nodes?: readonly OfflineNode[];
  onChange: (fixtures: Fixture[]) => void;
};

const arrows = new Map<string, [number, number]>([
  ["ArrowUp", [0, -1]], ["ArrowDown", [0, 1]],
  ["ArrowLeft", [-1, 0]], ["ArrowRight", [1, 0]],
]);

function constrain(percent: number) {
  return Math.max(5, Math.min(95, Math.round(percent)));
}

export function FixturePlot({ readOnly, fixtures, frames, selectedId, onSelect, onChange, library, nodes = [] }: Props) {
  const plane = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    clientX: number;
    clientY: number;
    x: number;
    y: number;
  } | null>(null);

  function move(target: Fixture, x: number, y: number) {
    onChange(fixtures.map(fixture => fixture.id === target.id
      ? { ...fixture, x: constrain(x), y: constrain(y) }
      : fixture));
  }

  const markers = fixtureMarkers(fixtures, frames, library);
  const selected = markers.find(marker => marker.fixture.id === selectedId);

  return (
    <section className="fixture-plot" aria-label="Venue plan">
      <h2>Venue plan <span>{markers.length}</span></h2>
      {nodes.length > 0 && <NodeSummary nodes={nodes} />}
      <p>{readOnly ? "Read-only fixture positions · Select a marker to inspect levels." : markers.length ? "Drag a marker or focus it and use the arrow keys to move it."
        : "Add fixtures in the patch editor or choose File > Import to load a PDF plan."}</p>
      <div className="plot-field">
        <div className="plot-plane" ref={plane}>
          {markers.map(marker => {
            const { fixture } = marker;
            return (
              <button
                key={fixture.id}
                type="button"
                className="plot-marker"
                aria-pressed={fixture.id === selectedId}
                aria-label={marker.label}
                style={{ left: `${fixture.x}%`, top: `${fixture.y}%` }}
                onClick={() => onSelect(fixture.id)}
                onKeyDown={event => {
                  if (readOnly) return;
                  const delta = arrows.get(event.key);
                  if (!delta) return;
                  event.preventDefault();
                  onSelect(fixture.id);
                  move(fixture, fixture.x + delta[0], fixture.y + delta[1]);
                }}
                onPointerDown={event => {
                  if (readOnly || event.button !== 0 || !event.isPrimary) return;
                  event.currentTarget.setPointerCapture(event.pointerId);
                  drag.current = {
                    pointer: event.pointerId, clientX: event.clientX, clientY: event.clientY,
                    x: fixture.x, y: fixture.y,
                  };
                }}
                onLostPointerCapture={() => { drag.current = null; }}
                onPointerMove={event => {
                  const anchor = drag.current;
                  if (anchor?.pointer !== event.pointerId || !plane.current) return;
                  const { width, height } = plane.current.getBoundingClientRect();
                  if (!width || !height) return;
                  const x = anchor.x + 100 * (event.clientX - anchor.clientX) / width;
                  const y = anchor.y + 100 * (event.clientY - anchor.clientY) / height;
                  if (constrain(x) !== fixture.x || constrain(y) !== fixture.y) move(fixture, x, y);
                }}
              >
                <FixtureLight marker={marker} />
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
