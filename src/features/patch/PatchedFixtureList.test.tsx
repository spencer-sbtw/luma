// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newFixture, profiles } from "../../domain/fixtures";
import { PatchedFixtureList } from "./PatchedFixtureList";
import { Desk } from "../../app/Desk";
import type { ProjectV1 } from "../../domain/project";

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(() => ({ promise: Promise.reject(new Error("Test PDF")), destroy: vi.fn() })),
}));

afterEach(cleanup);

it("searches names, addresses and profiles and keeps hidden fixtures selectable", () => {
  const a = { ...newFixture([]), name: "Front wash", universe: 12, address: 101 };
  const b = { ...newFixture([a]), name: "Back wash", universe: 7, address: 22, hiddenFromPlot: true };
  const onSelect = vi.fn();
  const onVisibility = vi.fn();
  render(<PatchedFixtureList fixtures={[a,b]} library={profiles} selectedId={b.id} onSelect={onSelect} onVisibility={onVisibility} />);
  const search = screen.getByLabelText("Search patched fixtures");
  expect(screen.getByRole("checkbox", { name: "Show Back wash on plot" })).toHaveProperty("checked", false);
  fireEvent.click(screen.getByRole("button", { name: "Select fixture Back wash" }));
  expect(onSelect).toHaveBeenCalledWith(b.id);
  fireEvent.change(search, { target: { value: "12.101" } });
  expect(screen.queryByRole("button", { name: "Select fixture Back wash" })).toBeNull();
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Front wash on plot" }));
  expect(onVisibility).toHaveBeenCalledWith(a.id, false);
  fireEvent.change(search, { target: { value: "generic dimmer" } });
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
});

it("shows an empty list without removing anything", () => {
  render(<PatchedFixtureList fixtures={[]} library={profiles} selectedId={null} onSelect={vi.fn()} onVisibility={vi.fn()} />);
  expect(screen.getByText("No patched fixtures yet.")).toBeTruthy();
});
it("keeps a hidden fixture patched and monitored, protects a pending draft and saves/reopens its visual data", async () => {
  const input = { start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined) };
  const fixture = newFixture([]);
  const project: ProjectV1 = {
    schemaVersion: 1, id: crypto.randomUUID(), name: "Test venue",
    pdfAssets: [], pages: [], devices: [], placements: [], associations: [],
    fixtureTypes: [{ id: "multi", name: "Multi", modes: [{ id: "standard", name: "Standard", footprint: 8,
      channels: { pan: 1, tilt: 2, panFine: 3, tiltFine: 4 },
      pixels: [{ red: 5, green: 6 }, { red: 7, green: 8 }] }] }],
    fixtures: [{ id: fixture.id, name: "Wash", typeId: "multi", modeId: "standard",
      rotationDeg: 45, panInvert: true, tiltInvert: true,
      gridPosition: { x: 22, y: 33 },
      patchBreaks: [{ id: crypto.randomUUID(), breakNumber: 1, address: 21, footprint: 8,
        protocolAddress: { kind: "sacn", universe: 15 } }] }],
  };
  let saved: ProjectV1 | undefined;
  const projectCommands = {
    new_show_v1: vi.fn(), import_pdf_v1: vi.fn(), read_project_pdf_v1: vi.fn(), export_project_v1: vi.fn(),
    save_project_v1: vi.fn(async ({ project }: { project: ProjectV1 }) => {
      saved = project;
      return { status: "ok" as const, value: { fileName: "Hidden.luma" } };
    }),
    open_project_v1: vi.fn(async () => ({ status: "ok" as const, value: { project: saved! } })),
  };
  render(<Desk title="Test" input={input} recent={{ project, fileName: "Test.luma" }} projectCommands={projectCommands} />);
  await waitFor(() => expect(input.start).toHaveBeenCalledWith("0.0.0.0", [15], true));
  expect(screen.getByRole("button", { name: /^Wash, universe/i })).toBeTruthy();
  fireEvent.change(screen.getByLabelText("Fixture name"), { target: { value: "Renamed wash" } });
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Wash on plot" }));
  expect(screen.queryByRole("button", { name: /^Wash, universe/i })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  expect(screen.getByRole("checkbox", { name: "Show Renamed wash on plot" })).toHaveProperty("checked", false);
  expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [15], true);
  expect(input.stop).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Save project/ }));
  await screen.findByText("Saved project as Hidden.luma.");
  expect(saved?.fixtures[0]).toMatchObject({ id: fixture.id, name: "Renamed wash", hiddenFromPlot: true,
    rotationDeg: 45, panInvert: true, tiltInvert: true, gridPosition: { x: 22, y: 33 },
    patchBreaks: [{ address: 21, protocolAddress: { kind: "sacn", universe: 15 } }] });
  expect(saved?.fixtureTypes[0]?.modes[0]).toMatchObject(project.fixtureTypes[0]!.modes[0]!);
  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  fireEvent.click(screen.getByRole("menuitem", { name: /^Open project/ }));
  await screen.findByText("Project opened locally. Live output remains disarmed.");
  const toggle = screen.getByRole("checkbox", { name: "Show Renamed wash on plot" });
  expect(toggle).toHaveProperty("checked", false);
  fireEvent.click(toggle);
  expect(screen.getByRole("button", { name: /^Renamed wash, universe/i })).toBeTruthy();
});

it("bounds a 502 fixture list while supporting selection, navigation and search of the last fixture", () => {
  const fixtures = Array.from({ length: 502 }, (_, i) => ({
    id: `f-${i}`, name: `Fixture ${i + 1}`, universe: 1, address: i + 1,
    profileId: "dimmer", modeId: "single", x: 0, y: 0,
  }));
  const onSelect = vi.fn();
  const onVisibility = vi.fn();
  render(<PatchedFixtureList fixtures={fixtures} library={profiles} selectedId="f-501" onSelect={onSelect} onVisibility={onVisibility} />);
  expect(screen.getAllByRole("checkbox")).toHaveLength(50);
  fireEvent.click(screen.getByRole("button", { name: "Show selected" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(2);
  expect(screen.getByRole("button", { name: "Select fixture Fixture 502" }).getAttribute("aria-pressed")).toBe("true");
  fireEvent.click(screen.getByRole("button", { name: "Previous" }));
  expect(screen.getAllByRole("checkbox")).toHaveLength(50);
  fireEvent.change(screen.getByLabelText("Search patched fixtures"), { target: { value: "1.502" } });
  expect(screen.getAllByRole("checkbox")).toHaveLength(1);
  fireEvent.click(screen.getByRole("button", { name: "Select fixture Fixture 502" }));
  expect(onSelect).toHaveBeenCalledWith("f-501");
  fireEvent.click(screen.getByRole("checkbox", { name: "Show Fixture 502 on plot" }));
  expect(onVisibility).toHaveBeenCalledWith("f-501", false);
});
