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
  fireEvent.change(screen.getByLabelText("sACN universe for source U1"), { target: { value: "12" } });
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

it("groups unresolved MA2 fixture modes and selects a catalogue mode before applying a patch", async () => {
  const patch: Show = {
    profiles: [], warnings: [],
    fixtures: [
      { key: "a", name: "Head A", profile: "ma2:Unknown head", mode: "", typeNumber: 4, universe: 3, address: 1 },
      { key: "b", name: "Head B", profile: "ma2:Unknown head", mode: "", typeNumber: 4, universe: 3, address: 11 },
      { key: "c", name: "Head C", profile: "ma2:Unknown head", mode: "", typeNumber: 5, universe: 3, address: 21, patchSpan: 4 },
      { key: "d", name: "Placeholder", profile: "ma2:Placeholder", mode: "", universe: 0, address: 0 },
    ],
  };
  const onImport = vi.fn(() => ({ profileCount: 1, fixtureCount: 3, warnings: [] }));
  render(<ShowImportPanel choose={async () => patch} onImport={onImport} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  expect(screen.getByText(/patch-only export/)).toBeTruthy();
  expect(screen.getAllByLabelText(/Fixture mode for #/)).toHaveLength(2);
  fireEvent.click(screen.getByRole("button", { name: "Use source universe numbers" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Head A/ }).disabled).toBe(true);
  fireEvent.click(screen.getAllByRole("button", { name: "Browse Open Fixture Library" })[0]!);
  fireEvent.change(await screen.findByLabelText("Search fixtures"), { target: { value: "showtec phantom 3r" } });
  fireEvent.change(screen.getByLabelText("Manufacturer and model"), { target: { value: "showtec/phantom-3r-beam" } });
  const mode = screen.getByLabelText<HTMLSelectElement>("DMX mode");
  const ten = Array.from(mode.options).find(option => option.text.includes("(10 slots)"))!;
  fireEvent.change(mode, { target: { value: ten.value } });
  fireEvent.click(screen.getByRole("button", { name: "Use mode for this type" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Head B/ }).disabled).toBe(false);
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Head C/ }).disabled).toBe(true);
  fireEvent.change(screen.getByLabelText("Fixture mode for #5 Unknown head"), { target: { value: JSON.stringify(["ofl:showtec/phantom-3r-beam", ten.value]) } });
  fireEvent.click(screen.getByRole("button", { name: "Select all mapped fixtures (3)" }));
  expect(screen.getByRole<HTMLInputElement>("checkbox", { name: /Placeholder/ }).checked).toBe(false);
  fireEvent.click(screen.getByRole("button", { name: /Import fixture types and selected fixtures/ }));
  expect(onImport).toHaveBeenCalledWith(patch, new Set([0, 1, 2]), expect.any(Map));
  const mappings = onImport.mock.calls[0] as unknown as [Show, Set<number>, Map<string, { profile: {id:string}; modeId:string }>];
  expect([...mappings[2].values()].map(item => item.profile.id)).toEqual(["ofl:showtec/phantom-3r-beam", "ofl:showtec/phantom-3r-beam"]);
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

it("stages a bulk fixture definition batch into an existing patch without losing universe selections", async () => {
  const patch: Show = {
    profiles: [], warnings: [],
    fixtures: [
      { key: "a", name: "Fixture A", profile: "ma2:Test Dimmer Main", mode: "", typeNumber: 1, universe: 3, address: 1 },
      { key: "b", name: "Fixture B", profile: "ma2:Test Wash Main", mode: "", typeNumber: 2, universe: 3, address: 10 }
    ],
  };
  const batch = {
    profiles: [
      { key: "ma2:Test Dimmer Main", name: "Test Dimmer", mode: "Main", footprint: 1, channels: { intensity: 1 } },
      { key: "ma2:Test Wash Main", name: "Test Wash", mode: "Main", footprint: 4, channels: { intensity: 1 } },
    ],
    files: [{ name: "a.xml", accepted: 1, messages: [] }, { name: "b.xml", accepted: 1, messages: [] },
      { name: "bad.xml", accepted: 0, messages: ["Invalid or unsupported show file."] }],
  };
  const onImport = vi.fn(() => ({ profileCount: 2, fixtureCount: 2, warnings: [] }));
  render(<ShowImportPanel choose={async () => patch} chooseProfiles={async () => batch} onImport={onImport} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  fireEvent.change(screen.getByLabelText("sACN universe for source U3"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("button", { name: "Choose fixture type files (bulk)" }));
  await screen.findByText(/Added 2 fixture mode definition/);
  expect(screen.getByText("bad.xml")).toBeTruthy();
  expect(screen.getByText("Invalid or unsupported show file.")).toBeTruthy();
  expect(screen.getByLabelText("sACN universe for source U3")).toHaveProperty("value", "12");
  expect(onImport).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("button", { name: "Select all mapped fixtures (2)" }));
  fireEvent.click(screen.getByRole("button", { name: /Import fixture types and selected fixtures/ }));
  expect(onImport).toHaveBeenCalledWith({ ...patch, profiles: batch.profiles,
    fixtures: patch.fixtures.map(f => ({...f, universe: 12})) }, new Set([0,1]));
});

it("preselects exact saved MA2 modes and offers manual overrides", async () => {
  const library = [{ id: "import:ma2:Pixel Bar", name: "Pixel Bar", modes: [
    { id: "100", name: "100", footprint: 100, channels: {} },
    { id: "80", name: "80", footprint: 80, channels: {} },
  ] }];
  const patch: Show = { profiles: [], warnings: [], fixtures: [
    { key: "a", name: "Bar A", profile: "ma2:Pixel Bar 100", typeNumber: 7, mode: "", universe: 1, address: 1, patchSpan: 97 },
    { key: "b", name: "Bar B", profile: "ma2:Pixel Bar", typeNumber: 8, mode: "", universe: 1, address: 201 },
  ] };
  const onImport = vi.fn(() => ({ profileCount: 0, fixtureCount: 1, warnings: [] }));
  render(<ShowImportPanel library={library} choose={async () => patch} onImport={onImport} />);
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  expect(screen.getByLabelText("Fixture mode for #7 Pixel Bar 100")).toHaveProperty("value", JSON.stringify(["import:ma2:Pixel Bar", "100"]));
  expect(screen.getByLabelText("Fixture mode for #8 Pixel Bar")).toHaveProperty("value", "");
  fireEvent.click(screen.getByRole("button", { name: "Use source universe numbers" }));
  fireEvent.click(screen.getByRole("button", { name: "Select all mapped fixtures (1)" }));
  fireEvent.click(screen.getByRole("button", { name: /Import fixture types and selected fixtures/ }));
  expect(onImport).toHaveBeenCalledWith(patch, new Set([0]));
});
