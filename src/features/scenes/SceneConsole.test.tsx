// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { SceneConsole } from "./SceneConsole";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const snapshot = {
  phase: "idle", positionMs: 0, durationMs: 0, activeId: null, received: 0, error: null, armed: null,
  scenes: [{ id: 9, name: "Wash", durationMs: 5000, first: 1, count: 3, received: 3 }],
};
afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
  vi.resetAllMocks();
});

it("keeps a hidden desktop console's failed status out of the accessible workspace", async () => {
  vi.mocked(invoke).mockRejectedValue(new Error("Unavailable"));
  render(<div hidden><SceneConsole /></div>);
  await screen.findByText(/Status unavailable/);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("requires confirmation for arming and records the requested range", async () => {
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "web_info_v1" ? { url: "example", token: "secret" } : snapshot);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SceneConsole />);
  fireEvent.click(await screen.findByText("Configure live output"));
  fireEvent.change(screen.getByLabelText("Destination"), { target: { value: "multicast" } });
  fireEvent.click(screen.getByText("Arm output"));
  expect(confirm).toHaveBeenCalledOnce();
  expect(invoke).not.toHaveBeenCalledWith("scene_v1", { action: expect.objectContaining({ op: "arm" }) });
  expect(screen.queryByText("secret")).toBeNull();
  fireEvent.change(screen.getByLabelText("Scene name"), { target: { value: "Intro" } });
  fireEvent.click(screen.getByText("Record"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("scene_v1", { action: {
    op: "record", name: "Intro", first: 1, count: 300, seconds: 10, multicast: false,
  } }));
});

it("confirms desktop playback at the selected offset and does not send web requests", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.mocked(invoke).mockResolvedValue({ ...snapshot, armed: { destination: "multicast", priority: 100 } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SceneConsole />);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "9" } });
  fireEvent.change(screen.getByRole("slider"), { target: { value: "900" } });
  fireEvent.click(screen.getByText("Play live"));
  expect(invoke).not.toHaveBeenCalledWith("scene_v1", { action: expect.objectContaining({ op: "play" }) });
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByText("Play live"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("scene_v1", {
    action: { op: "play", id: 9, offsetMs: 900, loop: false, destination: "multicast", priority: 100 },
  }));
  expect(fetch).not.toHaveBeenCalled();
});
