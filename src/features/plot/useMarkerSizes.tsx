import type { CSSProperties } from "react";

export const minimumMarkerSize = 4;
export const maximumMarkerSize = 48;

export function markerSize(kind: "fixture" | "device", value?: number) {
  const fallback = kind === "fixture" ? 37 : 26;
  return typeof value === "number" && Number.isFinite(value)
    ? Math.max(minimumMarkerSize, Math.min(maximumMarkerSize, Math.round(value))) : fallback;
}

export function markerProps(kind: "fixture" | "device", value?: number) {
  const size = markerSize(kind, value);
  return {
    "data-compact": size <= 16 ? "true" : undefined,
    style: { "--plot-marker-size": `${size}px` } as CSSProperties,
  };
}

export function resizeMarkers(items: readonly { id: string; kind: "fixture" | "device"; size?: number }[],
  selected: readonly string[], wheelDelta: number) {
  const ids = new Set(selected);
  const changes: Record<string, number> = {};
  if (!wheelDelta) return changes;
  for (const item of items) {
    if (!ids.has(item.id)) continue;
    const size = markerSize(item.kind, item.size);
    const next = markerSize(item.kind, size + (wheelDelta < 0 ? 2 : -2));
    if (size !== next) changes[item.id] = next;
  }
  return changes;
}
