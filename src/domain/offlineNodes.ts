import { z } from "zod";
import type { Node } from "./dmxlan";
import { describePort, type OutputBinding } from "./portBinding";

export type OfflineNode = Node & { id: string; bindings: OutputBinding[] };
export const maxOfflineNodes = 512;
export class NodeImportError extends Error {}

const ipv4 = z.ipv4();
const nameKey = (node: Node) => node.name.normalize("NFKC").trim().replace(/\s+/gu, " ").toLowerCase();
const ipKey = (node: Node) => node.ip.trim();

function deviceAddress(ip: string) {
  if (!ipv4.safeParse(ip).success) return false;
  const first = Number(ip.split(".")[0]);
  return first > 0 && first < 224 && first !== 127;
}

function counts(nodes: readonly Node[], key: (node: Node) => string) {
  const totals = new Map<string, number>();
  for (const node of nodes) {
    const value = key(node);
    totals.set(value, (totals.get(value) ?? 0) + 1);
  }
  return totals;
}

// Names and IPv4 addresses can flag ambiguity but cannot prove identity.
// Count the full preview so deselecting one row never hides a collision.
export function conflicts(nodes: readonly Node[], existing: readonly OfflineNode[]): string[][] {
  const names = counts(nodes, nameKey);
  const ips = counts(nodes, ipKey);
  const savedNames = new Set(existing.map(nameKey));
  const savedIps = new Set(existing.map(ipKey));
  return nodes.map(node => {
    const errors: string[] = [];
    const name = nameKey(node);
    const ip = ipKey(node);
    if (!name) errors.push("Missing node name.");
    else {
      if (savedNames.has(name)) errors.push("Name already in the offline inventory.");
      if (names.get(name)! > 1) errors.push("Duplicate name in this file.");
    }
    if (!deviceAddress(ip)) errors.push("Missing or invalid unicast IPv4 address.");
    else {
      if (savedIps.has(ip)) errors.push("IP address already in the offline inventory.");
      if (ips.get(ip)! > 1) errors.push("Duplicate IP address in this file.");
    }
    const ports = node.ports.map(port => port.number);
    if (ports.some(number => !Number.isSafeInteger(number) || number < 1)) {
      errors.push("Port numbers must be positive integers.");
    }
    if (new Set(ports).size !== ports.length) errors.push("Duplicate port number on this node.");
    return errors;
  });
}

export function mergeNodes(
  existing: readonly OfflineNode[],
  nodes: readonly Node[],
  selected: ReadonlySet<number>,
  makeId: () => string,
): OfflineNode[] {
  if (!selected.size) throw new NodeImportError("Select at least one node.");
  if (existing.length + selected.size > maxOfflineNodes) {
    throw new NodeImportError(`The offline inventory supports up to ${maxOfflineNodes} nodes.`);
  }
  const blocked = conflicts(nodes, existing);
  for (const index of selected) {
    if (!Number.isInteger(index) || blocked[index]?.length !== 0) {
      throw new NodeImportError("Selection contains missing or conflicting nodes. Review the preview again.");
    }
  }
  const ids = new Set(existing.map(node => node.id));
  const result = [...existing];
  nodes.forEach((node, index) => {
    if (!selected.has(index)) return;
    const id = makeId();
    if (!id.trim() || ids.has(id)) throw new NodeImportError("Could not assign a unique offline node ID. Try adding the selection again.");
    ids.add(id);
    result.push({
      ...node, id, ip: ipKey(node),
      bindings: node.ports.flatMap(port => {
        const result = describePort(port);
        return result.supported ? [result.binding] : [];
      }),
      position: node.position && { ...node.position },
      ports: node.ports.map(port => ({ ...port })),
      issues: [...node.issues],
    });
  });
  return result;
}
