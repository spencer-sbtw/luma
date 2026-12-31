// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { DeviceV1 } from "../../domain/project";
import { NodeEditor } from "./NodeEditor";

afterEach(cleanup);

function setup(authorize?: (action: string) => Promise<boolean>) {
  const device: DeviceV1 = {
    id: "00000000-0000-4000-8000-000000000001", name: "Stage", vendor: "Example",
    ports: [{ number: 3, direction: "output", binding: { kind: "sacn", universe: 10 } }],
  };
  const other = { ...device, id: "00000000-0000-4000-8000-000000000002", name: "Lobby" };
  const actions = { onApply: vi.fn(), onSelect: vi.fn(), onRemove: vi.fn(), onNew: vi.fn() };
  render(<NodeEditor device={device} devices={[device, other]} ip="192.0.2.5" authorize={authorize} {...actions} />);
  return { ...actions, device, other };
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("rejects invalid values and preserves zero-based Art-Net and node identity", () => {
  const { onApply, device } = setup();
  change("Node name", "  ");
  click("Apply changes");
  change("Node name", " Stage B ");
  change("Model", "grandMA2 NPU");
  change("sACN universe", "0");
  expect(screen.getByRole("alert").textContent).toContain("Port 3");
  click("Apply changes");
  change("Protocol", "artnet");
  change("Art-Net Port-Address", "");
  click("Apply changes");
  expect(onApply).not.toHaveBeenCalled();
  change("Art-Net Port-Address", "0");
  click("Apply changes");
  expect(onApply).toHaveBeenCalledWith({
    ...device, name: "Stage B", model: "grandMA2 NPU",
    ports: [{ number: 3, direction: "output", binding: { kind: "artnet", portAddress: 0 } }],
  });
});

it("clears non-output bindings and allocates unused port numbers", () => {
  const { onApply } = setup();
  change("Direction", "input");
  expect(screen.queryByLabelText("Protocol")).toBeNull();
  click("Add port");
  click("Apply changes");
  expect(onApply.mock.calls[0]![0].ports).toEqual([
    { number: 1, direction: "unknown" }, { number: 3, direction: "input" },
  ]);
});

it("fills only missing physical port positions in numeric order and never overwrites a saved binding", () => {
  const { onApply } = setup();
  change("Model", "grandMA3 processing unit L");
  click("Add missing preset ports");
  const groups = screen.getAllByRole("group").map(group => group.querySelector("legend")?.textContent);
  expect(groups).toEqual(["P1", "P2", "P3", "P4", "P5", "P6", "P7", "P8"]);
  click("Apply changes");
  expect(onApply.mock.calls[0]![0].ports[2]).toEqual({
    number: 3, direction: "output", binding: { kind: "sacn", universe: 10 },
  });
  expect(onApply.mock.calls[0]![0].ports[0]).toEqual({ number: 1, direction: "unknown" });
});

it("switches inspectors and confirms node removal", () => {
  const { onSelect, other, onNew, onRemove } = setup();
  change("Node", other.id);
  expect(onSelect).toHaveBeenCalledWith(other.id);
  click("Back to fixture patch");
  expect(onSelect).toHaveBeenCalledWith(null);
  click("+ New");
  expect(onNew).toHaveBeenCalledOnce();
  click("Remove node");
  expect(onRemove).not.toHaveBeenCalled();
  click("Confirm removal");
  expect(onRemove).toHaveBeenCalledOnce();
});

it("requires the shared PIN authorization for persistent node configuration, with no draft loss on cancellation", async () => {
  const authorize = vi.fn().mockResolvedValueOnce(false).mockResolvedValueOnce(true)
    .mockResolvedValueOnce(false).mockResolvedValueOnce(true);
  const { onApply, onRemove } = setup(authorize);
  change("sACN universe", "12");
  click("Apply changes");
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Apply changes" }).disabled).toBe(false));
  expect(onApply).not.toHaveBeenCalled();
  expect(screen.getByLabelText("sACN universe")).toHaveProperty("value", "12");
  click("Apply changes");
  await waitFor(() => expect(onApply).toHaveBeenCalledOnce());
  click("Remove node");
  click("Confirm removal");
  await waitFor(() => expect(screen.getByRole<HTMLButtonElement>("button", { name: "Confirm removal" }).disabled).toBe(false));
  expect(onRemove).not.toHaveBeenCalled();
  click("Confirm removal");
  await waitFor(() => expect(onRemove).toHaveBeenCalledOnce());
});
