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

it.each([false, true])("keeps arming confirmation and records with unicast-only=%s", async unicastOnly => {
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "web_info_v1" ? { url: "example", token: "secret" } : snapshot);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SceneConsole />);
  fireEvent.click(await screen.findByText("Configure live output"));
  expect(screen.getByLabelText("Destination")).toHaveProperty("value", "multicast");
  fireEvent.change(screen.getByLabelText("Output interface (local IPv4)"), { target: { value: "127.0.0.1" } });
  fireEvent.click(screen.getByText("Arm output"));
  expect(confirm).toHaveBeenCalledExactlyOnceWith("Arm live sACN to multicast via 127.0.0.1 at priority 100? Only the desktop can start output.");
  expect(invoke).not.toHaveBeenCalledWith("scene_v1", { action: expect.objectContaining({ op: "arm" }) });
  expect(screen.queryByText("secret")).toBeNull();
  fireEvent.change(screen.getByLabelText("Scene name"), { target: { value: "Intro" } });
  if (unicastOnly) fireEvent.click(screen.getByLabelText("Unicast only"));
  fireEvent.click(screen.getByText("Record"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("scene_v1", { action: {
    op: "record", name: "Intro", first: 1, count: 300, seconds: 10, multicast: !unicastOnly,
  } }));
});

it("confirms desktop playback at the selected offset and does not send web requests", async () => {
  const fetch = vi.fn();
  vi.stubGlobal("fetch", fetch);
  vi.mocked(invoke).mockResolvedValue({ ...snapshot, armed: { destination: "multicast", priority: 100, outputInterface: "127.0.0.1" } });
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<SceneConsole />);
  fireEvent.change(await screen.findByRole("combobox"), { target: { value: "9" } });
  fireEvent.change(screen.getByRole("slider"), { target: { value: "900" } });
  fireEvent.click(screen.getByText("Play live"));
  expect(invoke).not.toHaveBeenCalledWith("scene_v1", { action: expect.objectContaining({ op: "play" }) });
  confirm.mockReturnValue(true);
  fireEvent.click(screen.getByText("Play live"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("scene_v1", {
    action: { op: "play", id: 9, offsetMs: 900, loop: false, destination: "multicast", priority: 100, outputInterface: "127.0.0.1" },
  }));
  expect(fetch).not.toHaveBeenCalled();
});

it("requires a local output IP and sends it only after explicit arming confirmation", async () => {
  vi.mocked(invoke).mockImplementation(async cmd => cmd === "web_info_v1" ? { url: "example", token: "secret" } : snapshot);
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(true);
  render(<SceneConsole />);
  fireEvent.click(await screen.findByText("Configure live output"));
  const input = screen.getByLabelText("Output interface (local IPv4)");
  fireEvent.change(input, { target: { value: "0.0.0.0" } });
  fireEvent.click(screen.getByText("Arm output"));
  expect((await screen.findByRole("alert")).textContent).toMatch(/local IPv4 address/);
  expect(confirm).not.toHaveBeenCalled();
  fireEvent.change(input, { target: { value: "127.0.0.1" } });
  fireEvent.click(screen.getByText("Arm output"));
  await waitFor(() => expect(invoke).toHaveBeenCalledWith("scene_v1", {
    action: { op: "arm", destination: "multicast", priority: 100, outputInterface: "127.0.0.1" },
  }));
});
