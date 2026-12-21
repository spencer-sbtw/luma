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
