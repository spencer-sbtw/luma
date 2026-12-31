// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Desk } from "../../app/Desk";
import { defaultNetwork, persistNetwork } from "./network";
import * as highlight from "../../shared/highlight";
import * as scenes from "../../shared/scenes";
import * as ipc from "../../shared/ipc";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(() => ({ promise: Promise.reject(new Error("Test PDF")), destroy: vi.fn() })),
}));

const inactive = { configured: true, armed: false, remainingMs: 0, warning: null };
afterEach(() => { cleanup(); vi.restoreAllMocks(); vi.unstubAllGlobals(); localStorage.clear(); });

it("requires verified PIN to unlock and explicit confirmed PIN arming before any selection output", async () => {
  vi.stubGlobal("__TAURI_INTERNALS__", {});
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  let status = inactive;
  vi.spyOn(highlight, "highlightStatus").mockImplementation(async () => status);
  const verify = vi.spyOn(highlight, "highlightVerify").mockResolvedValueOnce(false).mockResolvedValue(true);
  const arm = vi.spyOn(highlight, "highlightArm").mockImplementation(async () => status = { ...inactive, armed: true, remainingMs: 120000 });
  const selection = vi.spyOn(highlight, "highlightSelection").mockResolvedValue({ ...inactive, armed: true, remainingMs: 120000 });
  const disable = vi.spyOn(highlight, "highlightDisable").mockImplementation(async () => status = inactive);
  vi.spyOn(ipc, "publishPlot").mockResolvedValue(undefined);
  vi.spyOn(scenes, "webAccess").mockResolvedValue({ url: "example", token: "test" });
  vi.spyOn(scenes, "sceneRequest").mockResolvedValue({
    phase: "idle", positionMs: 0, durationMs: 0, activeId: null, received: 0, scenes: [], armed: null, error: null,
  });
  vi.spyOn(window, "confirm").mockReturnValue(true);
  persistNetwork({ ...defaultNetwork, outputInterface: "192.0.2.10" });
  const input = { start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined) };
  render(<Desk input={input} title="Test" />);
  await screen.findByRole("button", { name: "Unlock layout" });
  await waitFor(() => expect(highlight.highlightStatus).toHaveBeenCalled());
  fireEvent.click(screen.getByRole("button", { name: "Unlock layout" }));
  fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "111111" } });
  fireEvent.click(screen.getByRole("button", { name: "Verify PIN" }));
  await screen.findByText("PIN verification failed or action was not permitted.");
  expect(screen.getByRole("button", { name: "Unlock layout" })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Verify PIN" }));
  await screen.findByRole("button", { name: "Lock layout" });
  expect(verify).toHaveBeenCalledTimes(2);
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
  expect(selection).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Highlight" }));
  expect(arm).not.toHaveBeenCalled();
  fireEvent.change(screen.getByLabelText("PIN"), { target: { value: "123456" } });
  fireEvent.click(screen.getByRole("button", { name: "Verify PIN" }));
  await screen.findByRole("button", { name: /Highlight LIVE/ });
  expect(arm).toHaveBeenCalledWith("123456", expect.objectContaining({ outputInterface: "192.0.2.10" }));
  fireEvent.click(screen.getByRole("button", { name: "Select fixture Fixture 1" }));
  await waitFor(() => expect(selection).toHaveBeenCalledWith(expect.objectContaining({ fixtures: expect.any(Array) }), [expect.any(String)]));
  fireEvent.click(screen.getByRole("button", { name: /Highlight LIVE/ }));
  await waitFor(() => expect(disable).toHaveBeenCalledOnce());
  expect(localStorage.getItem("luma.network.v1")).not.toContain("123456");
});