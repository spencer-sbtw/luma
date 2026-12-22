import type { OfflineNode } from "../../domain/offlineNodes";
import type { DeviceV1, PlacementV1, ProjectV1 } from "../../domain/project";

export type Point = { x: number; y: number };

export function importedDevice(node: OfflineNode): DeviceV1 {
  return {
    id: node.id, name: node.name.trim(), model: node.model || undefined, offlineIp: node.ip,
    ports: node.ports.map(port => {
      const binding = node.bindings.find(item => item.port === port.number);
      return {
        number: port.number,
        direction: port.direction === "Output" ? "output" : port.direction === "Input" ? "input" : "unknown",
        binding: binding && { kind: "sacn", universe: binding.universe },
      };
    }),
  };
}

// Source plan units are unknown. Preserve relative spacing, never infer physical scale.
export function nodePositions(nodes: readonly OfflineNode[], occupied: Point[]) {
  const coords = nodes.flatMap(n => n.position ? [n.position] : []);
  const xs = coords.map(p => p.x), ys = coords.map(p => p.y);
  const left = Math.min(...xs), top = Math.min(...ys);
  const width = Math.max(...xs) - left, height = Math.max(...ys) - top;
  const result: Record<string, Point> = {};
  const used = [...occupied];
  for (const node of nodes) {
    const p = node.position;
    const suggested = p && (width || height) ? {
      x: width ? 7 + 86 * ((p.x - left) / width) : 50,
      y: height ? 8 + 80 * ((p.y - top) / height) : 50,
    } : null;
    const position = freePosition(used, suggested);
    result[node.id] = position;
    used.push(position);
  }
  return result;
}

export function freePosition(used: Point[], suggested: Point | null = null): Point {
  const clear = (p: Point, gap: number) => Number.isFinite(p.x) && Number.isFinite(p.y)
    && used.every(other => Math.abs(other.x - p.x) >= gap || Math.abs(other.y - p.y) >= gap);
  if (suggested && clear(suggested, 1)) return suggested;
  for (const step of [14, 7, 3, 1]) {
    for (let y = 88; y >= 5; y -= step) {
      for (let x = 8; x <= 94; x += step) {
        if (clear({ x, y }, step * 0.8)) return { x, y };
      }
    }
  }
  return { x: 50, y: 50 };
}

export function nodePlacement(id: string, point: Point, pageId: string): PlacementV1 {
  return { target: { kind: "device", id }, pageId, x: point.x / 100, y: point.y / 100, rotationDeg: 0 };
}

export function removeDevices(project: ProjectV1, ids: Set<string>): ProjectV1 {
  return {
    ...project,
    devices: project.devices.filter(device => !ids.has(device.id)),
    placements: project.placements.filter(p => p.target.kind !== "device" || !ids.has(p.target.id)),
    associations: project.associations.filter(a => !ids.has(a.deviceId)),
  };
}
