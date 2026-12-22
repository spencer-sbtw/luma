import { expect, it, vi } from "vitest";
import example from "../../contracts/workspace-v1.example.json";
import { chooseDmxlan, chooseShow, input, loadWorkspace } from "./ipc";
import { z } from "zod";
import { previewSchema } from "../domain/dmxlan";
import { showSchema } from "../domain/show";
import schema from "../../contracts/dmxlan-v1.schema.json";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));

it("requests only workspace_v1 and rejects incompatible responses", async () => {
  invoke.mockResolvedValueOnce(example).mockResolvedValueOnce({ ...example, version: 2 });
  await expect(loadWorkspace()).resolves.toEqual(example);
  await expect(loadWorkspace()).rejects.toThrow();
  expect(invoke.mock.calls).toEqual([["workspace_v1"], ["workspace_v1"]]);
});

it("uses only versioned input commands and validates every sample", async () => {
  invoke.mockClear();
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce([{ universe: 1, slots: [-1], ageMs: 0 }]);
  await input.start("192.0.2.1", [1]);
  await expect(input.read()).rejects.toThrow();
  await input.stop();
  expect(invoke.mock.calls).toEqual([
    ["start_input_v1", { address: "192.0.2.1", universes: [1] }],
    ["read_input_v1"], ["stop_input_v1"],
  ]);
});

it("requests a native preview without a caller-supplied path or any write command", async () => {
  expect(z.toJSONSchema(previewSchema)).toEqual(schema);
  invoke.mockClear();
  const empty = { nodes: [], warnings: ["Empty"] };
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(empty)
    .mockResolvedValueOnce({ ...empty, nodes: [{}] });
  await expect(chooseDmxlan()).resolves.toBeNull();
  await expect(chooseDmxlan()).resolves.toEqual(empty);
  await expect(chooseDmxlan()).rejects.toThrow();
  expect(invoke.mock.calls).toEqual(Array(3).fill(["preview_dmxlan_v1"]));
});

it("requests and validates the versioned show importer response", async () => {
  const show = {
    profiles: [{ key: "Wash.gdtf", name: "Wash", mode: "Standard", footprint: 3, channels: { intensity: 1 } }],
    fixtures: [{ key: "one", name: "Stage wash", profile: "Wash.gdtf", mode: "Standard", universe: 2, address: 1 }],
    warnings: [],
  };
  expect(showSchema.parse(show)).toEqual(show);
  invoke.mockClear();
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(show).mockResolvedValueOnce({ ...show, profiles: [{ ...show.profiles[0], footprint: 513 }] });
  await expect(chooseShow()).resolves.toBeNull();
  await expect(chooseShow()).resolves.toEqual(show);
  await expect(chooseShow()).rejects.toThrow();
  expect(invoke.mock.calls).toEqual(Array(3).fill(["preview_show_v1"]));
});

it("forwards an explicit receive interface and validates read-only packet counters", async () => {
  invoke.mockClear();
  const stats = {
    interface: "127.0.0.1", groups: [1], total: 8, loopback: 8, accepted: 3,
    preview: 1, synchronized: 1, nonDmx: 1, invalid: 0, unsubscribed: 1, staleOrDuplicate: 1,
  };
  invoke.mockResolvedValueOnce(null).mockResolvedValueOnce(stats)
    .mockResolvedValueOnce({ ...stats, total: 4294967296 });
  await input.start("0.0.0.0", [1], false, "127.0.0.1");
  await expect(input.diagnostics?.()).resolves.toEqual(stats);
  await expect(input.diagnostics?.()).rejects.toThrow();
  expect(invoke.mock.calls).toEqual([
    ["start_input_v1", { address: "0.0.0.0", universes: [1], multicast: false, multicastInterface: "127.0.0.1" }],
    ["read_input_diagnostics_v1"], ["read_input_diagnostics_v1"],
  ]);
});
