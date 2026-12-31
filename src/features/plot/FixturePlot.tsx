import { DeviceDot, type PlotDevice } from "./DeviceDot";
import { usePlotSelection } from "./usePlotSelection";
import { markerProps, resizeMarkers } from "./useMarkerSizes";
import { useRef, useState, type PointerEvent, type WheelEvent } from "react";
import { clampZoom, maximumZoom, minimumZoom } from "./planCoordinates";
import type { Fixture } from "../../domain/fixtures";
import type { OfflineNode } from "../../domain/offlineNodes";
import { useFixtureMarkers, FixtureLight, FixtureDetails, type LivePlot } from "./FixtureLight";
import "./plot.css";

type Props = LivePlot & {
  devices?: readonly PlotDevice[];
  onMoveDevices?: (updates: Record<string, { x: number; y: number }>) => void;
  readOnly?: boolean;
  layoutLocked?: boolean;
  onResizeMarkers?: (sizes: Record<string, number>) => void;
  onSelectionChange?: (ids: readonly string[]) => void;
  nodes?: readonly OfflineNode[];
  onChange: (fixtures: Fixture[]) => void;
};

export function FixturePlot({ readOnly, layoutLocked, onResizeMarkers, fixtures, frames, selectedId, onSelect, onSelectionChange, onChange, library, nodes = [], devices = [], onMoveDevices }: Props) {
  const plane = useRef<HTMLDivElement>(null);
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const panDrag = useRef<{ pointer: number; x: number; y: number; clientX: number; clientY: number; button: number; moved: boolean } | null>(null);

  const markers = useFixtureMarkers(fixtures, frames, library);
  const items = [
    ...markers.map(marker => ({ target: marker.fixture, marker, label: marker.label })),
    ...devices.map(target => ({ target, marker: null, label: [target.name, target.detail].filter(Boolean).join(", ") })),
  ];
  const selection = usePlotSelection({
    surface: plane, active: selectedId, select: onSelect, step: 0.01, readOnly, layoutLocked, zoom, onSelectionChange,
    items: items.filter(item => item.marker || onMoveDevices).map(({ target }) => ({
      id: target.id, x: target.x / 100, y: target.y / 100,
    })),
    commit(points) {
      if (layoutLocked || readOnly) return;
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
  function zoomAt(next: number, clientX?: number, clientY?: number) {
    const value = clampZoom(next);
    const bounds = plane.current?.getBoundingClientRect();
    if (bounds && value !== zoom) {
      const ratio = value / zoom;
      const field = plane.current?.parentElement?.getBoundingClientRect();
      const x = clientX ?? ((field?.left ?? bounds.left) + (field?.width ?? bounds.width) / 2);
      const y = clientY ?? ((field?.top ?? bounds.top) + (field?.height ?? bounds.height) / 2);
      setPan({ x: pan.x + (x - bounds.left) * (1 - ratio), y: pan.y + (y - bounds.top) * (1 - ratio) });
    }
    setZoom(value);
  }
  function wheel(event: WheelEvent<HTMLDivElement>) {
    event.preventDefault();
    zoomAt(zoom * (event.deltaY < 0 ? 1.12 : 1 / 1.12), event.clientX, event.clientY);
  }
  function pointerDown(event: PointerEvent<HTMLDivElement>) {
    if (event.isPrimary && (event.button === 0 || event.button === 1)) {
      event.preventDefault();
      event.currentTarget.setPointerCapture(event.pointerId);
      panDrag.current = { pointer: event.pointerId, ...pan, clientX: event.clientX, clientY: event.clientY, button: event.button, moved: false };
    } else selection.field.onPointerDown?.(event);
  }
  function pointerMove(event: PointerEvent<HTMLDivElement>) {
    const drag = panDrag.current;
    if (drag && drag.pointer === event.pointerId) {
      drag.moved ||= Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) >= 3;
      if (drag.moved) setPan({ x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
    } else selection.field.onPointerMove?.(event);
  }
  function finishPan(event: PointerEvent<HTMLDivElement>) {
    const drag = panDrag.current;
    if (drag?.pointer === event.pointerId) {
      panDrag.current = null;
      if (drag.button === 0 && !drag.moved && Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) < 3) selection.clear();
    } else selection.field.onPointerUp?.(event);
  }

  return (
    <section className="fixture-plot" aria-label="Venue plan">
      <div className="grid-plan-heading">
        <h2>Venue plan <span>{items.length}</span></h2>
        <div className="pdf-plan-controls" aria-label="Grid controls">
          <button type="button" aria-label="Zoom out" disabled={zoom <= minimumZoom} onClick={() => zoomAt(zoom / 1.2)}>-</button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= maximumZoom} onClick={() => zoomAt(zoom * 1.2)}>+</button>
          <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Fit</button>
        </div>
      </div>
      {nodes.length > 0 && <NodeSummary nodes={nodes} />}
      <p>{readOnly ? "Read-only fixture positions · Select a marker to inspect levels." : items.length ? "Scroll to zoom. Click blank space to deselect; left-drag to pan; right-drag to box-select; right-click for menu. Shift-click adds selection."
        : "Add fixtures in the patch editor or choose File > Import to load a PDF plan."}</p>
      {!readOnly && items.length > 0 && <p>Save the project to keep grid positions.</p>}

      <div className="plot-field" {...selection.field} onWheel={wheel}
        onPointerDown={pointerDown} onPointerMove={pointerMove} onPointerUp={finishPan}
        onPointerCancel={event => { panDrag.current = null; selection.field.onPointerCancel?.(event); }}
        onLostPointerCapture={event => { panDrag.current = null; selection.field.onLostPointerCapture?.(event); }}>
        {selection.controls}
        <div className="plot-plane" ref={plane} style={{ transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})` }}>
          {selection.box}
          {selection.bounding}
          {items.map(({ target, marker, label }) => {
            const locked = readOnly || (!marker && !onMoveDevices);
            const position = selection.position(target.id, target.x / 100, target.y / 100);
            const appearance = markerProps(marker ? "fixture" : "device", target.markerSize);
            return (
              <button
                key={target.id}
                type="button"
                className={marker ? "plot-marker" : "plot-marker device"}
                {...selection.marker(target.id, locked)}
                aria-label={label}
                title={label}
                data-compact={appearance["data-compact"]}
                onWheel={event => {
                  if (readOnly || layoutLocked || !onResizeMarkers || !selection.selectedIds.includes(target.id)) return;
                  event.stopPropagation();
                  event.preventDefault();
                  const changes = resizeMarkers(items.map(item => ({ id: item.target.id,
                    kind: item.marker ? "fixture" : "device", size: item.target.markerSize })),
                    selection.selectedIds, event.deltaY);
                  if (Object.keys(changes).length) onResizeMarkers(changes);
                }}
                style={{ ...appearance.style, left: `${Math.round(position.x * 1000000) / 10000}%`, top: `${Math.round(position.y * 1000000) / 10000}%`, transform: `translate(-50%, -50%) scale(${1 / zoom})` }}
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
