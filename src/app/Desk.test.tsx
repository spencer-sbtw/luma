// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Desk } from "./Desk";

afterEach(cleanup);
function setup() {
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([{ universe: 1, ageMs: 0, slots: [128] }]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  render(<Desk input={input} title="Test">{null}</Desk>);
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
  fireEvent.change(screen.getByLabelText("Local IPv4 address"), { target: { value: "192.0.2.1" } });
  expect(input.start).not.toHaveBeenCalled();
  return input;
}

it("listens only on request, projects a frame and stops after a universe edit", async () => {
  const input = setup();
  fireEvent.click(screen.getByText("Start listening"));
  await screen.findByText("50%");
  expect(input.start).toHaveBeenCalledWith("192.0.2.1", [1]);
  fireEvent.change(screen.getByLabelText("sACN universe"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Apply changes"));
  await waitFor(() => expect(input.stop).toHaveBeenCalledOnce());
  await screen.findByText("Offline");
  expect(screen.queryByText("50%")).toBeNull();
});

it("clears a failed input and reports an unconfirmed stop", async () => {
  const input = setup();
  input.read.mockRejectedValueOnce("private");
  input.stop.mockRejectedValueOnce("private");
  fireEvent.click(screen.getByText("Start listening"));
  await screen.findByText("Stop failed");
  expect(screen.queryByText(/private/)).toBeNull();
  fireEvent.click(screen.getByText("Stop"));
  await screen.findByText("Offline");
  expect(input.stop).toHaveBeenCalledTimes(2);
});

it("does not poll on bind failure and allows a retry", async () => {
  const input = setup();
  input.start.mockRejectedValueOnce("private");
  fireEvent.click(screen.getByText("Start listening"));
  expect((await screen.findByRole("alert")).textContent).toContain("UDP port 5568");
  expect(input.read).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Start listening"));
  await screen.findByText("50%");
  expect(screen.queryByRole("alert")).toBeNull();
  fireEvent.click(screen.getByText("Stop"));
  await screen.findByText("Offline");
});

it("shows stale levels while the following poll is pending and ignores late responses", async () => {
  vi.useFakeTimers();
  try {
    const input = setup();
    const frame = { universe: 1, ageMs: 2400, slots: [128] };
    let resume!: () => void;
    input.read.mockResolvedValueOnce([frame]).mockImplementationOnce(
      () => new Promise(resolve => { resume = () => resolve([frame]); })
    );
    await act(async () => { fireEvent.click(screen.getByText("Start listening")); });
    expect(screen.getByText("50%")).toBeTruthy();
    await act(async () => { await vi.advanceTimersByTimeAsync(101); });
    expect(screen.getByText("Stale")).toBeTruthy();
    await act(async () => { fireEvent.click(screen.getByText("Stop")); });
    await act(async () => { resume(); });
    expect(screen.getByText("Missing")).toBeTruthy();
    expect(input.read).toHaveBeenCalledTimes(2);
  } finally {
    vi.useRealTimers();
  }
});
