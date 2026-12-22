// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Show } from "../../domain/show";
import { ShowImportPanel } from "./ShowImportPanel";

afterEach(cleanup);

const show: Show = {
  profiles: [{ key: "GDTF/Wash.gdtf", name: "Wash", mode: "Standard", footprint: 3, channels: { intensity: 1 } }],
  fixtures: [
    { key: "one", name: "Stage wash", profile: "GDTF/Wash.gdtf", mode: "Standard", universe: 1, address: 1 },
    { key: "two", name: "Unpatched", profile: "GDTF/Wash.gdtf", mode: "Standard", universe: 0, address: 0 },
  ],
  warnings: ["Only supported single-break patches are imported."],
};

it("reviews supported show formats and imports only selected patched fixtures", async () => {
  const onImport = vi.fn(() => ({ profileCount: 1, fixtureCount: 1, warnings: [] }));
  render(<ShowImportPanel choose={async () => show} onImport={onImport} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  expect(screen.getByText("Only supported single-break patches are imported.")).toBeTruthy();
  expect((screen.getByRole("checkbox", { name: /Unpatched/ }) as HTMLInputElement).disabled).toBe(true);
  expect((screen.getByRole("checkbox", { name: /Stage wash/ }) as HTMLInputElement).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("sACN universe for Stage wash"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Stage wash/ }));
  fireEvent.click(screen.getByRole("button", { name: /Import fixture types and selected fixtures/ }));
  expect(onImport).toHaveBeenCalledWith({
    ...show,
    fixtures: [
      { ...show.fixtures[0], universe: 12 },
      show.fixtures[1],
    ],
  }, new Set([0]));
  expect(screen.getByRole("status").textContent).toContain("Imported 1 fixture type(s) and 1 patched fixture(s)");
});

it("does not apply a cancelled or failed file choice", async () => {
  const onImport = vi.fn();
  const choose = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("private path"));
  render(<ShowImportPanel choose={choose} onImport={onImport} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("File selection cancelled.");
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  expect(await screen.findByRole("alert")).toBeTruthy();
  expect(screen.getByRole("alert").textContent).not.toContain("private path");
  expect(onImport).not.toHaveBeenCalled();
});

it("surfaces known format limitations without exposing arbitrary error details", async () => {
  const choose = vi.fn().mockRejectedValueOnce("GDTF geometry references require offset expansion.")
    .mockRejectedValueOnce("private path and contents");
  render(<ShowImportPanel choose={choose} onImport={vi.fn()} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  expect((await screen.findByRole("alert")).textContent).toContain("GDTF geometry references require offset expansion.");
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).not.toContain("private path");
  expect(alert.textContent).toContain("under 64 MiB");
});

it("imports standalone MA2 profiles without implying a zero-fixture failure", async () => {
  const ma2: Show = {
    profiles: [{ key: "ma2:Example Wash", name: "Example Wash", mode: "14 channel", footprint: 14, channels: { intensity: 10, red: 4, green: 5, blue: 6, white: 7 } }],
    fixtures: [], warnings: ["Unmapped channels are excluded from visualisation."],
  };
  const onImport = vi.fn(() => ({ profileCount: 1, fixtureCount: 0, warnings: ma2.warnings }));
  const onOpenPatch = vi.fn();
  render(<ShowImportPanel choose={async () => ma2} onImport={onImport} onOpenPatch={onOpenPatch} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  fireEvent.click(screen.getByRole("button", { name: "Import fixture types (1)" }));
  expect(onImport).toHaveBeenCalledWith(ma2, new Set());
  expect(screen.getByRole("status").textContent).toContain("Imported 1 fixture type(s).");
  expect(screen.getByRole("status").textContent).toContain("Unmapped channels");
  fireEvent.click(screen.getByRole("button", { name: "Open fixture patch" }));
  expect(onOpenPatch).toHaveBeenCalledOnce();
});
