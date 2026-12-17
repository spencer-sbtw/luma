import { useRef } from "react";
import { modeFor, type Fixture, type Profile } from "../../domain/fixtures";
import type { OfflineNode } from "../../domain/offlineNodes";
import type { Frame } from "../../domain/frames";
import { projectLight } from "./light";
import "./plot.css";

type Props = {
  library?: readonly Profile[];
  nodes?: readonly OfflineNode[];
  fixtures: readonly Fixture[];
  frames: readonly Frame[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (fixtures: Fixture[]) => void;
};

const arrows = new Map<string, [number, number]>([
  ["ArrowUp", [0, -1]], ["ArrowDown", [0, 1]],
  ["ArrowLeft", [-1, 0]], ["ArrowRight", [1, 0]],
]);

function constrain(percent: number) {
  return Math.max(5, Math.min(95, Math.round(percent)));
}

export function FixturePlot({ fixtures, frames, selectedId, onSelect, onChange, library, nodes = [] }: Props) {
  const plane = useRef<HTMLDivElement>(null);
  const drag = useRef<{
    pointer: number;
    clientX: number;
    clientY: number;
    x: number;
    y: number;
  } | null>(null);
  const byUniverse = new Map(frames.map(frame => [frame.universe, frame]));

  function move(target: Fixture, x: number, y: number) {
    onChange(fixtures.map(fixture => fixture.id === target.id
      ? { ...fixture, x: constrain(x), y: constrain(y) }
      : fixture));
  }

  const markers = fixtures.map(fixture => {
    const mode = modeFor(fixture, library);
    const light = projectLight(mode, fixture.address, byUniverse.get(fixture.universe));
    const level = light.state === "Current" ? `${light.percent}%` : light.state;
    const detail = light.state === "Current"
      ? `${mode?.channels.intensity ? "Intensity" : "Peak"} ${level} · RGB ${light.rgb.join(" / ")}`
      : light.state;
    return { fixture, light, level, detail };
  });
  const selected = markers.find(marker => marker.fixture.id === selectedId);

  return (
    <section className="fixture-plot" aria-label="Fixture visualiser">
      <h2>Fixture view <span>{markers.length}</span></h2>
      {nodes.length > 0 && <NodeSummary nodes={nodes} />}
      <p>{markers.length ? "Drag a marker or focus it and use the arrow keys to move it."
        : "Add a fixture in the patch editor to place it here."}</p>
      <div className="plot-field">
        <div className="plot-plane" ref={plane}>
          {markers.map(({ fixture, light, level, detail }) => (
            <button
              key={fixture.id}
              type="button"
              className="plot-marker"
              aria-pressed={fixture.id === selectedId}
              aria-label={`${fixture.name}, universe ${fixture.universe}, address ${fixture.address}, ${detail}`}
              style={{ left: `${fixture.x}%`, top: `${fixture.y}%` }}
              onClick={() => onSelect(fixture.id)}
              onKeyDown={event => {
                const delta = arrows.get(event.key);
                if (!delta) return;
                event.preventDefault();
                onSelect(fixture.id);
                move(fixture, fixture.x + delta[0], fixture.y + delta[1]);
              }}
              onPointerDown={event => {
                if (event.button !== 0 || !event.isPrimary) return;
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
              <span className="plot-lamp" style={light.state === "Current" ? {
                background: `rgb(${light.rgb.join(",")})`,
                boxShadow: `0 0 1.4rem rgb(${light.rgb.join(",")})`,
              } : undefined} />
              <span className="plot-caption">
                <span>{fixture.name}</span>
                <strong>{level}</strong>
              </span>
            </button>
          ))}
        </div>
      </div>
      {selected && (
        <p className="plot-details">
          <strong>{selected.fixture.name}</strong> · U{selected.fixture.universe} / {selected.fixture.address}
          {" · "}{selected.detail}
        </p>
      )}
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
