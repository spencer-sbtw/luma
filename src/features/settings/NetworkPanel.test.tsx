// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { NetworkPanel } from "./NetworkPanel";
import { defaultNetwork, persistNetwork, readNetwork, validateNetwork } from "./network";

const invoke = vi.hoisted(() => vi.fn());
vi.mock("@tauri-apps/api/core", () => ({ invoke }));
const status = { configured: true, armed: false, remainingMs: 0, warning: null };
afterEach(() => { cleanup(); localStorage.clear(); invoke.mockReset(); });

it("stores only non-sensitive validated receive and send configuration", () => {
  expect(validateNetwork({ ...defaultNetwork, outputInterface: "0.0.0.0" }, true)).toMatch(/local IPv4/);
  expect(validateNetwork({ ...defaultNetwork, destination: "not-address" })).toMatch(/unicast/);
  const v = { ...defaultNetwork, multicast: true, multicastInterface: "192.0.2.2", outputInterface: "192.0.2.2" };
  persistNetwork(v);
  expect(readNetwork()).toEqual(v);
  expect(JSON.stringify(readNetwork())).not.toContain("PIN");
});

it("only reveals a typed PIN after verification and never stores it", async () => {
  invoke.mockResolvedValue(true);
  const save = vi.fn();
  render(<NetworkPanel value={defaultNetwork} onSave={save} status={status} onStatus={vi.fn()} outputBusy={false} />);
  const pin = screen.getByLabelText("Current PIN");
  fireEvent.change(pin, { target: { value: "123456" } });
  expect(pin).toHaveProperty("type", "password");
  fireEvent.click(screen.getByText("Verify and view PIN"));
  await waitFor(() => expect(pin).toHaveProperty("type", "text"));
  expect(invoke).toHaveBeenCalledWith("highlight_verify_pin_v1", { pin: "123456" });
  fireEvent.click(screen.getByText("Hide verified PIN"));
  expect(pin).toHaveProperty("type", "password");
  expect(pin).toHaveProperty("value", "");
  expect(localStorage.length).toBe(0);
  expect(save).not.toHaveBeenCalled();
});

it("does not save invalid output config or arm on Save", () => {
  const save = vi.fn();
  render(<NetworkPanel value={defaultNetwork} onSave={save} status={status} onStatus={vi.fn()} outputBusy={false} />);
  fireEvent.change(screen.getByLabelText("Output interface (local IPv4)"), { target: { value: "0.0.0.0" } });
  fireEvent.click(screen.getByText("Save network settings"));
  expect(screen.getByRole("alert").textContent).toMatch(/local IPv4/);
  expect(save).not.toHaveBeenCalled();
  expect(invoke).not.toHaveBeenCalled();
});