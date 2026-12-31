import { useState, type Dispatch, type SetStateAction } from "react";
import { entityId } from "../../domain/fixtures";
import { maxOfflineNodes, type OfflineNode } from "../../domain/offlineNodes";
import { deviceV1Schema, type DeviceV1, type ProjectV1 } from "../../domain/project";
import { freePosition, importedDevice, nodePlacement, nodePositions, removeDevices, type Point } from "./planNodes";

export function usePlanNodes(
  project: ProjectV1, setProject: Dispatch<SetStateAction<ProjectV1>>,
  pageId: string | undefined, select: (id: string | null) => void,
  report: (error: string) => void,
) {
  const [drafts, setDrafts] = useState(new Map<string, DeviceV1>());
  function changeDraft(id: string, value: DeviceV1 | null) {
    setDrafts(old => {
      const next = new Map(old);
      if (value) next.set(id, value);
      else next.delete(id);
      return next;
    });
  }
  const [sources, setSources] = useState<OfflineNode[]>([]);
  const [revision, resetRevision] = useState(0);
  function reset() {
    setDrafts(new Map());
    setSources([]);
    resetRevision(value => value + 1);
  }

  const occupied = project.placements.filter(p => p.pageId === pageId).map(p => ({ x: p.x * 100, y: p.y * 100 }));
  const plotted = project.devices.map((node, index) => {
    const point = node.gridPosition ?? { x: 8 + index % 10 * 9, y: 88 - (Math.floor(index / 10) % 10) * 9 };
    return { ...point, id: node.id, name: node.name, detail: node.offlineIp ?? node.model, markerSize: node.markerSize };
  });

  function add(devices: DeviceV1[], positions: Record<string, Point>) {
    setProject(current => ({
      ...current,
      devices: [...current.devices, ...devices.map(device => ({ ...device, gridPosition: positions[device.id] }))],
      placements: pageId ? [...current.placements, ...devices.map(d => nodePlacement(d.id, positions[d.id]!, pageId))]
        : current.placements,
    }));
    report("");
    select(devices[0]!.id);
  }

  function create() {
    if (project.devices.length >= maxOfflineNodes) return report("This project already contains 512 nodes.");
    const id = entityId();
    let n = 1;
    while (project.devices.some(d => d.name === "Node " + n)) n++;
    add([{ id, name: "Node " + n, ports: [{ number: 1, direction: "unknown" }] }],
      { [id]: freePosition(pageId ? occupied : plotted) });
  }

  function remove(ids: Set<string>) {
    setDrafts(old => new Map([...old].filter(([id]) => !ids.has(id))));
    setProject(current => removeDevices(current, ids));
    setSources(old => old.filter(node => !ids.has(node.id)));
    select(null);
    report("");
  }

  function updateInventory(next: OfflineNode[]) {
    const added = next.filter(n => !sources.some(old => old.id === n.id));
    const removed = new Set(sources.filter(old => !next.some(n => n.id === old.id)).map(n => n.id));
    if (removed.size) remove(removed);
    if (added.length) {
      const devices = added.map(importedDevice);
      if (project.devices.length + devices.length > maxOfflineNodes) return "This selection exceeds the project limit of 512 nodes.";
      if (devices.some(device => !deviceV1Schema.safeParse(device).success)) return "Check node names (64 characters maximum), models and ports.";
      if (devices.some(device => project.devices.some(d => d.name.trim().toLowerCase() === device.name.toLowerCase()
        || (device.offlineIp && d.offlineIp === device.offlineIp)))) {
        return "A node name or IP address is already in this project. Review the selection.";
      }
      add(devices, nodePositions(added, pageId ? occupied : plotted));
    }
    setSources(next);
  }

  function apply(device: DeviceV1) {
    const linked = project.associations.filter(a => a.deviceId === device.id);
    const previous = project.devices.find(d => d.id === device.id);
    const invalid = linked.filter(a => {
      const before = previous?.ports.find(p => p.number === a.portNumber);
      const after = device.ports.find(p => p.number === a.portNumber);
      return !after || JSON.stringify(before?.binding) !== JSON.stringify(after.binding);
    });
    if (invalid.length && !window.confirm(`Remove ${invalid.length} logical links affected by the new port settings?`)) return false;
    setProject(current => ({
      ...current, devices: current.devices.map(item => item.id === device.id ? { ...device, gridPosition: item.gridPosition, markerSize: item.markerSize } : item),
      associations: current.associations.filter(a => !invalid.includes(a)),
    }));
    return true;
  }

  return { reset, revision, drafts, changeDraft, plotted, sources, create, remove, updateInventory, apply,
    move: (updates: Record<string, Point>) => setProject(current => ({
      ...current,
      devices: current.devices.map(device => {
        const gridPosition = updates[device.id];
        return gridPosition ? { ...device, gridPosition } : device;
      }),
    })),
  };
}
