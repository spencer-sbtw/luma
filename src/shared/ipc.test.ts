import { expect, it, vi } from "vitest";
import example from "../../contracts/workspace-v1.example.json";
import { input, loadWorkspace } from "./ipc";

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
