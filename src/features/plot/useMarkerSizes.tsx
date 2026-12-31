import { useState, type CSSProperties } from "react";

type Sizes = { fixture: number; device: number };
const storageKey = "luma.plot.markerSizes.v1";
const defaults: Sizes = { fixture: 37, device: 26 };
const minSize = 4;
const maxSize = 48;

function bounded(value: unknown, fallback: number): number {
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(minSize, Math.min(maxSize, Math.round(value))) : fallback;
}

function loadSizes(): Sizes {
  try {
    const saved = JSON.parse(localStorage.getItem(storageKey) ?? "null") as Partial<Sizes> | null;
    return { fixture: bounded(saved?.fixture, defaults.fixture), device: bounded(saved?.device, defaults.device) };
  } catch {
    return defaults;
  }
}

export function useMarkerSizes() {
  const [sizes, setSizes] = useState(loadSizes);
  function update(kind: keyof Sizes, value: number) {
    const next = { ...sizes, [kind]: bounded(value, sizes[kind]) };
    setSizes(next);
    try {
      localStorage.setItem(storageKey, JSON.stringify(next));
    } catch {
      // Rendering remains available when local browser storage is unavailable.
    }
  }
  function markerProps(kind: keyof Sizes) {
    return {
      "data-compact": sizes[kind] <= 16 ? "true" : undefined,
      style: { "--plot-marker-size": `${sizes[kind]}px` } as CSSProperties,
    };
  }
  const controls = (
    <div className="plot-marker-controls" role="group" aria-label="Marker sizes">
      {(["fixture", "device"] as const).map(kind => (
        <label key={kind}>
          {kind === "fixture" ? "Fixture size" : "Node size"}
          <input type="range" aria-label={kind === "fixture" ? "Fixture size" : "Node size"} min={minSize} max={maxSize} step={1}
            value={sizes[kind]} onChange={event => update(kind, event.currentTarget.valueAsNumber)} />
          <span>{sizes[kind]} px</span>
        </label>
      ))}
    </div>
  );
  return { controls, markerProps };
}
