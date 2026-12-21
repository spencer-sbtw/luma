// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { maxUniverses, staleMs } from "../../domain/frames";
import { SacnPreview, previewUniverseKey } from "./SacnPreview";

afterEach(cleanup);

it("prioritizes the preview universe only when the patch does not already monitor it", () => {
  const patched = Array.from({ length: maxUniverses + 1 }, (_, index) => index + 1);
  expect(previewUniverseKey(patched, null)).toBe(patched.join(","));
  expect(previewUniverseKey(patched, 2)).toBe(patched.join(","));
  expect(previewUniverseKey(patched, 17).split(",").slice(0, maxUniverses))
    .toEqual(["17", ...patched.slice(0, 15).map(String)]);
});

it("shows fresh slot levels without turning absent or stale slots into zero", () => {
  const props = { universe: 1, onUniverse: vi.fn(), onClose: vi.fn(), multicast: false, onMulticast: vi.fn() };
  const { rerender } = render(<SacnPreview {...props} frames={[{ universe: 1, slots: [0, 128], ageMs: 0 }]} />);
  fireEvent.change(screen.getByLabelText("Receive mode"), { target: { value: "multicast" } });
  expect(props.onMulticast).toHaveBeenCalledWith(true);
  const slots = screen.getAllByRole("listitem");
  expect(slots).toHaveLength(512);
  expect(slots[0]?.textContent).toBe("1 0");
  expect(slots[1]?.textContent).toBe("2 128");
  expect(slots[2]?.textContent).toBe("3 —");
  fireEvent.change(screen.getByLabelText("Preview universe"), { target: { value: "0" } });
  fireEvent.click(screen.getByRole("button", { name: "View" }));
  expect(screen.getByRole("alert").textContent).toContain("1 to 63999");
  expect(props.onUniverse).not.toHaveBeenCalled();
  rerender(<SacnPreview {...props} frames={[{ universe: 1, slots: [64], ageMs: staleMs }]} />);
  expect(screen.queryByRole("listitem")).toBeNull();
  expect(screen.getByRole("status").textContent).toContain("no current signal");
});

it("lists sources and pins only the preview display", async () => {
  const low = { cid: "1".repeat(32), name: "Backup", ip: "192.0.2.2", priority: 1, ageMs: 0, slots: [10], automatic: false };
  const high = { cid: "2".repeat(32), name: "MA2", ip: "192.0.2.10", priority: 100, ageMs: 0, slots: [100], automatic: true };
  const readSources = vi.fn().mockResolvedValue([high, low]);
  render(<SacnPreview universe={1} onUniverse={vi.fn()} onClose={vi.fn()} multicast
    onMulticast={vi.fn()} readSources={readSources} frames={[{ universe: 1, slots: [100], ageMs: 0 }]} />);
  expect(await screen.findByText("MA2 / 192.0.2.10 / priority 100 (Auto)")).toBeTruthy();
  expect(screen.getByLabelText("DMX slots").firstChild?.textContent).toBe("1 100");
  fireEvent.change(screen.getByLabelText("Displayed sender"), { target: { value: low.cid } });
  expect(screen.getByLabelText("DMX slots").firstChild?.textContent).toBe("1 10");
  fireEvent.change(screen.getByLabelText("Displayed sender"), { target: { value: "" } });
  expect(screen.getByLabelText("DMX slots").firstChild?.textContent).toBe("1 100");
});
