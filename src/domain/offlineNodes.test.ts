import { expect, it, vi } from "vitest";
import type { Node } from "./dmxlan";
import { conflicts, mergeNodes } from "./offlineNodes";

const port = {
  number: 1, direction: "Output", mode: "Normal", rdm: "", protocol: "sACN", universe: "1",
};
const node: Node = {
  name: "Stage left", ip: "192.0.2.1", model: "Test", label: "Rack",
  position: { x: 12, y: 34 }, ports: [port], issues: [],
};
const other: Node = { ...node, name: "Stage right", ip: "192.0.2.2" };
const saved = { ...node, id: "existing", bindings: [] };

it("normalizes only verified primary bindings and preserves the raw port records", () => {
  const source = { ...node, ports: [
    { ...port, mode: "Single", universe: "00042" },
    { ...port, number: 2, mode: "Single", protocol: "Art-Net", universe: "-1" },
  ] };
  const imported = mergeNodes([], [source], new Set([0]), () => "new")[0]!;
  expect(imported.bindings).toEqual([{ port: 1, protocol: "sACN", universe: 42 }]);
  expect(imported.ports).toEqual(source.ports);
});

it("flags all ambiguous rows even when only one was selected", () => {
  const rows = [node, { ...other, name: "  ＳTAGE   LEFT " }, { ...other, ip: " 192.0.2.1 " }];
  const result = conflicts(rows, []);
  expect(result.map(errors => errors.length)).toEqual([2, 1, 1]);
  expect(() => mergeNodes([], rows, new Set([0]), () => "new")).toThrow();
});

it("rejects collisions on either existing name or IP and never updates a match", () => {
  const rows = [{ ...other, name: node.name }, { ...node, name: other.name }];
  expect(conflicts(rows, [saved]).map(errors => errors.length)).toEqual([1, 1]);
  const existing = [saved];
  expect(() => mergeNodes(existing, [node], new Set([0]), () => "new")).toThrow();
  expect(existing).toEqual([saved]);
});

it.each(["", "0.0.0.0", "127.0.0.1", "224.0.0.1", "255.255.255.255",
  "192.0.2", "10.0.0.256", "10.0.0.-1", "10.0.0.1/24", "::1"])("blocks invalid device IP %s", ip => {
  expect(conflicts([{ ...node, ip }], [])[0]).toHaveLength(1);
});

it("blocks blank names, invalid and repeated port numbers separately", () => {
  const rows = [{ ...node, name: " ", ports: [port, port] },
    { ...other, ports: [{ ...port, number: 1.5 }] }];
  expect(conflicts(rows, []).map(errors => errors.length)).toEqual([2, 1]);
});

it("preserves existing records and source detail on explicitly selected rows only", () => {
  const pending = { ...other, issues: ["Unknown port mode"] };
  const merged = mergeNodes([saved], [node, pending], new Set([1]), () => "new");
  expect(merged).toEqual([saved, { ...pending, id: "new", bindings: [] }]);
  expect(merged[1]!.position).not.toBe(pending.position);
  expect(merged[1]!.ports[0]).not.toBe(pending.ports[0]);
  expect(merged[1]!.issues).not.toBe(pending.issues);
  expect(() => mergeNodes(merged, [pending], new Set([0]), () => "duplicate")).toThrow();
});

it("validates the whole selection before requesting any IDs", () => {
  const makeId = vi.fn(() => "new");
  for (const selection of [[], [0, 1], [0, 2], [-1], [0.5], [NaN]]) {
    expect(() => mergeNodes([saved], [other, node], new Set(selection), makeId)).toThrow();
  }
  expect(makeId).not.toHaveBeenCalled();
});

it("rejects an ID collision without committing a partial addition", () => {
  expect(() => mergeNodes([], [node, other], new Set([0, 1]), () => "same")).toThrow();
  expect(() => mergeNodes([saved], [other], new Set([0]), () => saved.id)).toThrow();
  expect(() => mergeNodes([], [node], new Set([0]), () => " ")).toThrow();
});

it("caps the resulting inventory at 512 nodes", () => {
  const existing = Array.from({ length: 511 }, (_, n) => ({
    ...saved, id: String(n), name: `Node ${n}`, ip: `10.0.${Math.floor(n / 250)}.${n % 250 + 1}`,
  }));
  expect(mergeNodes(existing, [node], new Set([0]), () => "last")).toHaveLength(512);
  expect(() => mergeNodes(existing, [node, other], new Set([0, 1]), () => "new")).toThrow();
  expect(existing).toHaveLength(511);
});
