// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Desk } from "./Desk";
import type { Show } from "../domain/show";
import type { ProjectV1 } from "../domain/project";
import * as scenesIpc from "../shared/scenes";

it("moves and configures a reviewed node and undoes its import without deleting manual nodes", async () => {
  const input = { start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined) };
  const chooseNodes = async () => ({ warnings: [], nodes: [{
    name: "Stage rack", model: "Test", label: "", ip: "192.0.2.1", issues: [], position: null,
    ports: [{ number: 1, direction: "Output", mode: "Single", protocol: "sACN", universe: "7", rdm: "" }],
  }] });
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  render(<Desk input={input} title="Test" chooseNodes={chooseNodes} />);
  menu("Edit");
  menu("New node");
  await screen.findByRole("button", { name: "Node 1" });
  menu("File");
  menu("Import");
  menu("dmXLAN…");
  fireEvent.click(screen.getByText("Choose dmXLAN file"));
  fireEvent.click(await screen.findByText("Select all eligible"));
  fireEvent.click(screen.getByText("Add selected (1)"));
  await screen.findByText("Undo last import");
  fireEvent.click(screen.getByText("Close"));
  const dot = await screen.findByRole("button", { name: /Stage rack, 192/ });
  const x = parseFloat(dot.style.left);
  fireEvent.keyDown(dot, { key: "ArrowRight" });
  expect(parseFloat(dot.style.left)).toBeCloseTo(x + 1);
  fireEvent.change(screen.getByLabelText("Node name"), { target: { value: "Upstage rack" } });
  fireEvent.click(screen.getByRole("button", { name: "Node 1" }));
  fireEvent.click(dot);
  expect(screen.getByLabelText("Node name")).toHaveProperty("value", "Upstage rack");
  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  expect(await screen.findByRole("button", { name: /Upstage rack, 192/ })).toBe(dot);
  menu("View");
  menu("Offline nodes");
  fireEvent.click(screen.getByText("Undo last import"));
  await screen.findByText("Last import undone.");
  fireEvent.click(screen.getByText("Close"));
  expect(screen.queryByRole("button", { name: /Upstage rack/ })).toBeNull();
  expect(screen.getByRole("button", { name: "Node 1" })).toBeTruthy();
});
vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: { workerSrc: "" },
  getDocument: vi.fn(() => ({
    promise: Promise.reject(new Error("Test PDF")),
    destroy: vi.fn(() => Promise.resolve()),
  })),
}));

afterEach(() => {
  cleanup();
  vi.unstubAllGlobals();
});
function setup() {
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([{ universe: 1, ageMs: 0, slots: [128] }]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  render(<Desk input={input} title="Test" chooseShow={async () => null}>{null}</Desk>);
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
  return input;
}

it("opens desktop scenes beside the fixture patch without a modal", () => {
  setup();
  const sidebar = screen.getByRole("complementary", { name: "Fixture patch and scenes" });
  const scenesTab = screen.getAllByRole("button", { name: "Scenes" }).find(button => sidebar.contains(button));
  expect(scenesTab).toBeTruthy();
  fireEvent.click(scenesTab!);
  expect(screen.getByRole("region", { name: "Scenes" })).toBeTruthy();
  expect(screen.queryByRole("dialog")).toBeNull();
  expect(screen.queryByRole("button", { name: "Apply changes" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "Fixture patch" }));
  expect(screen.getByRole("button", { name: "Apply changes" })).toBeTruthy();
  expect(screen.queryByRole("region", { name: "Scenes" })).toBeNull();
});

it("uses the existing receive-only subscription for the optional sACN pane", async () => {
  const input = setup();
  await waitFor(() => expect(input.start).toHaveBeenCalledWith("0.0.0.0", [1], true));
  expect(screen.queryByRole("region", { name: "sACN preview" })).toBeNull();
  fireEvent.click(screen.getByRole("button", { name: "sACN preview" }));
  fireEvent.click(screen.getByRole("button", { name: "Next universe" }));
  await waitFor(() => expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [2, 1], true));
  fireEvent.change(screen.getByLabelText("Preview universe"), { target: { value: "42" } });
  fireEvent.click(screen.getByRole("button", { name: "View" }));
  await waitFor(() => expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [42, 1], true));
  fireEvent.click(screen.getByRole("button", { name: "Close preview" }));
  await waitFor(() => expect(input.start).toHaveBeenLastCalledWith("0.0.0.0", [1], true));
  expect(screen.queryByRole("region", { name: "sACN preview" })).toBeNull();
});

it("automatically listens on all interfaces and follows the patch", async () => {
  const input = setup();
  await screen.findByText("50%");
  expect(input.start).toHaveBeenCalledWith("0.0.0.0", [1], true);
  fireEvent.change(screen.getByLabelText("sACN universe"), { target: { value: "2" } });
  fireEvent.click(screen.getByText("Apply changes"));
  await waitFor(() => expect(input.start).toHaveBeenCalledWith("0.0.0.0", [2], true));
  expect(input.stop).not.toHaveBeenCalled();
  expect(screen.queryByText("50%")).toBeNull();
});

function menu(name: string) {
  fireEvent.click(screen.getByRole("menuitem", { name }));
}

it("adds an imported fixture type and reviewed patch fixture into the session editor", async () => {
  const show: Show = {
    profiles: [{
      key: "Wash.gdtf", name: "Wash", mode: "Standard", footprint: 3, channels: { intensity: 1 },
    }],
    fixtures: [{
      key: "mvr-fixture", name: "Stage wash", profile: "Wash.gdtf", mode: "Standard",
      universe: 12, address: 101,
    }],
    warnings: [],
  };
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  render(<Desk input={input} title="Test" chooseShow={async () => show}>{null}</Desk>);
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  menu("File");
  menu("Import");
  menu("MA2 XML / MVR / GDTF…");
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  fireEvent.change(screen.getByLabelText("sACN universe for source U12"), { target: { value: "12" } });
  fireEvent.click(screen.getByRole("checkbox", { name: /Stage wash/ }));
  fireEvent.click(screen.getByRole("button", { name: /Import fixture types and selected fixtures/ }));
  expect(await screen.findByLabelText("Fixture name")).toHaveProperty("value", "Stage wash");
  expect(screen.getByLabelText("Profile")).toHaveProperty("value", "import:gdtf:Wash.gdtf");
  expect(screen.getByLabelText("Mode")).toHaveProperty("value", "Standard");
  expect(screen.getByLabelText("sACN universe")).toHaveProperty("value", "12");
  expect(screen.getByLabelText("DMX address")).toHaveProperty("value", "101");
});

it("keeps the PDF-centred workspace dominant and exposes keyboard-accessible menus", () => {
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const { container } = render(<Desk input={input} title="Venue" chooseShow={async () => null}>{null}</Desk>);
  expect(container.querySelector(".central-plan")).toBeTruthy();
  expect(container.querySelectorAll(".plot-field")).toHaveLength(1);
  const fileMenu = screen.getByRole("menuitem", { name: "File" });
  fireEvent.keyDown(fileMenu, { key: "Enter" });
  menu("Import");
  expect(screen.getByRole("menuitem", { name: "PDF plan…" })).toBe(document.activeElement);
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  fireEvent.keyDown(document.activeElement!, { key: "Escape" });
  expect(document.activeElement).toBe(fileMenu);
  menu("View");
  menu("Hide patch editor");
  expect(screen.queryByRole("button", { name: "Add fixture" })).toBeNull();
  menu("Edit");
  menu("New fixture");
  expect(screen.getByRole("button", { name: "Add fixture" })).toBeTruthy();
});

it("cancels a dirty project open and leaves the open command untouched", async () => {
  vi.stubGlobal("ResizeObserver", class {
    constructor(private callback: ResizeObserverCallback) {}
    observe() {
      this.callback([{ contentRect: { width: 800, height: 600 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    disconnect() {}
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillStyle: "",
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const openProject = vi.fn();
  const importPdf = vi.fn(async () => ({
    status: "ok" as const,
    value: {
      asset: { id: "00000000-0000-4000-8000-000000000010", fileName: "plan.pdf", byteLength: 4 },
      pages: [{ id: "00000000-0000-4000-8000-000000000011", assetId: "00000000-0000-4000-8000-000000000010", pageIndex: 0 }],
    },
  }));
  const saveProject = vi.fn(async () => ({ status: "cancelled" as const }));
  const exportProject = vi.fn(async () => ({ status: "cancelled" as const }));
  const projectCommands = {
    new_show_v1: vi.fn(),
    open_project_v1: openProject,
    save_project_v1: saveProject,
    export_project_v1: exportProject,
    import_pdf_v1: importPdf,
    read_project_pdf_v1: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  };
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<Desk input={input} title="Venue" projectCommands={projectCommands}>{null}</Desk>);

  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  menu("Import");
  menu("PDF plan…");
  await screen.findByText(/PDF added to the plan/);
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Open project…" }));

  expect(window.confirm).toHaveBeenCalledOnce();
  expect(openProject).not.toHaveBeenCalled();
  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Save project…" }));
  await waitFor(() => expect(saveProject).toHaveBeenCalledOnce());
  expect(saveProject).toHaveBeenCalledWith(expect.objectContaining({
    project: expect.objectContaining({
      pdfAssets: [expect.objectContaining({ fileName: "plan.pdf" })],
      pages: [expect.objectContaining({ pageIndex: 0 })],
      fixtureTypes: [expect.objectContaining({ id: "dimmer" })],
      fixtures: [expect.objectContaining({
        name: "Fixture 1",
        patchBreaks: [expect.objectContaining({ protocolAddress: { kind: "sacn", universe: 1 } })],
      })],
      placements: [expect.objectContaining({
        target: expect.objectContaining({ kind: "fixture" }),
      })],
    }),
  }));
});

it("warns before discarding unsaved scenes, then clears selection on project open", async () => {
  const input = {
    start: vi.fn().mockResolvedValue(undefined),
    read: vi.fn().mockResolvedValue([]),
    stop: vi.fn().mockResolvedValue(undefined),
  };
  const nextProject: ProjectV1 = {
    schemaVersion: 1, id: "00000000-0000-4000-8000-000000000001", name: "New venue",
    pdfAssets: [], pages: [], fixtureTypes: [], fixtures: [], devices: [], placements: [], associations: [],
  };
  let opened = false;
  let unsaved = true;
  const sceneStatus = vi.spyOn(scenesIpc, "sceneRequest").mockImplementation(async () => ({
    phase: "idle", positionMs: 0, durationMs: 0, activeId: null, armed: null,
    received: 0, error: null, unsaved: unsaved && !opened,
    scenes: [{ id: 9, name: opened ? "New scene" : "Old scene", durationMs: 5000, first: 1, count: 3, received: 3 }],
  }));
  const openProject = vi.fn(async () => {
    opened = true;
    return { status: "ok" as const, value: { project: nextProject } };
  });
  const projectCommands = {
    new_show_v1: vi.fn(),
    open_project_v1: openProject,
    save_project_v1: vi.fn(async () => {
      unsaved = false;
      return { status: "ok" as const, value: { fileName: "Venue.luma" } };
    }),
    export_project_v1: vi.fn(async () => ({ status: "ok" as const, value: { fileName: "Copy.luma" } })),
    import_pdf_v1: vi.fn(),
    read_project_pdf_v1: vi.fn(),
  };
  const confirm = vi.spyOn(window, "confirm").mockClear().mockReturnValue(false);
  try {
    render(<Desk title="Venue" input={input} projectCommands={projectCommands} />);
    await screen.findByText("Unsaved");
    const sidebar = screen.getByRole("complementary", { name: "Fixture patch and scenes" });
    fireEvent.click(screen.getAllByRole("button", { name: "Scenes" }).find(button => sidebar.contains(button))!);
    const selection = await screen.findByLabelText("Recorded scenes");
    fireEvent.change(selection, { target: { value: "9" } });

    menu("File");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Open project/ }));
    expect(confirm).toHaveBeenCalledOnce();
    expect(openProject).not.toHaveBeenCalled();
    expect(selection).toHaveProperty("value", "9");

    menu("File");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Export project copy/ }));
    await screen.findByText("Exported a project copy as Copy.luma.");
    expect(screen.getByText("Unsaved")).toBeTruthy();

    menu("File");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Save project/ }));
    await screen.findByText("Saved", {}, { timeout: 3000 });

    menu("File");
    fireEvent.click(screen.getByRole("menuitem", { name: /^Open project/ }));
    expect(confirm).toHaveBeenCalledOnce();
    await screen.findByRole("option", { name: /New scene/ });
    expect(screen.getByLabelText("Recorded scenes")).toHaveProperty("value", "");
    expect(screen.queryByText("Unsaved")).toBeNull();
  } finally {
    sceneStatus.mockRestore();
    confirm.mockRestore();
  }
});

it("saves moved blank-grid fixtures and nodes, and restores their patch and positions", async () => {
  const input = {
    start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined),
  };
  let saved: ProjectV1 | undefined;
  const saveProject = vi.fn(async ({ project }: { project: ProjectV1 }) => {
    saved = project;
    return { status: "ok" as const, value: { fileName: "Grid.luma" } };
  });
  const projectCommands = {
    new_show_v1: vi.fn(),
    open_project_v1: vi.fn(async () => ({ status: "ok" as const, value: { project: saved! } })),
    save_project_v1: saveProject,
    export_project_v1: vi.fn(),
    import_pdf_v1: vi.fn(),
    read_project_pdf_v1: vi.fn(),
  };
  render(<Desk title="Venue" input={input} projectCommands={projectCommands} />);
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
  const fixture = screen.getByRole("button", { name: /Fixture 1, universe/i });
  fireEvent.keyDown(fixture, { key: "ArrowRight" });
  const fixtureX = parseFloat(fixture.style.left);
  menu("Edit");
  menu("New node");
  const node = await screen.findByRole("button", { name: "Node 1" });
  fireEvent.keyDown(node, { key: "ArrowRight" });
  const nodeX = parseFloat(node.style.left);

  fireEvent.change(screen.getByLabelText("Node name"), { target: { value: "Grid rack" } });
  menu("File");
  fireEvent.click(screen.getByRole("menuitem", { name: /^Save project/ }));
  expect(screen.getByText("Apply or discard all fixture and node edits before saving.")).toBeTruthy();
  expect(saveProject).not.toHaveBeenCalled();

  fireEvent.click(screen.getByRole("button", { name: "Apply changes" }));
  await screen.findByRole("button", { name: "Grid rack" });
  menu("File");
  fireEvent.click(screen.getByRole("menuitem", { name: /^Save project/ }));
  await screen.findByText("Saved project as Grid.luma.");
  expect(saved?.fixtures[0]).toMatchObject({
    name: "Fixture 1", gridPosition: { x: fixtureX },
    patchBreaks: [{ address: 1, protocolAddress: { kind: "sacn", universe: 1 } }],
  });
  expect(saved?.fixtureTypes[0]).toMatchObject({ id: "dimmer" });
  expect(saved?.devices[0]).toMatchObject({ name: "Grid rack", gridPosition: { x: nodeX } });
  expect(saved?.pages).toEqual([]);

  menu("File");
  fireEvent.click(screen.getByRole("menuitem", { name: /^Open project/ }));
  await screen.findByText("Project opened locally. Live output remains disarmed.");
  expect(parseFloat(screen.getByRole("button", { name: /Fixture 1, universe/i }).style.left)).toBeCloseTo(fixtureX);
  expect(parseFloat(screen.getByRole("button", { name: "Grid rack" }).style.left)).toBeCloseTo(nodeX);
});

it("starts a fresh show only after confirmation and saves without the previous patch or nodes", async () => {
  const input = { start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined) };
  const previous: ProjectV1 = {
    schemaVersion: 1, id: "00000000-0000-4000-8000-000000000099", name: "Previous venue",
    pdfAssets: [], pages: [], fixtureTypes: [], fixtures: [], devices: [], placements: [], associations: [],
  };
  const newShow = vi.fn().mockResolvedValue(undefined);
  const saveProject = vi.fn(async () => ({ status: "ok" as const, value: { fileName: "New.luma" } }));
  const confirm = vi.spyOn(window, "confirm").mockReturnValue(false);
  try {
    render(<Desk input={input} title="Venue" recent={{ project: previous, fileName: "Old.luma" }} projectCommands={{
      new_show_v1: newShow, open_project_v1: vi.fn(), save_project_v1: saveProject,
      export_project_v1: vi.fn(), import_pdf_v1: vi.fn(), read_project_pdf_v1: vi.fn(),
    }} />);
    fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));
    menu("Edit");
    menu("New node");
    await screen.findByRole("button", { name: "Node 1" });
    menu("File");
    menu("New Show");
    expect(newShow).not.toHaveBeenCalled();
    expect(screen.getByRole("heading", { name: "Previous venue" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Node 1" })).toBeTruthy();

    confirm.mockReturnValue(true);
    newShow.mockRejectedValueOnce({ message: "Stop scene playback first." });
    menu("File");
    menu("New Show");
    await screen.findByText("Stop scene playback first.");
    expect(screen.getByRole("heading", { name: "Previous venue" })).toBeTruthy();
    expect(screen.getByRole("button", { name: "Node 1" })).toBeTruthy();

    menu("File");
    menu("New Show");
    await screen.findByRole("heading", { name: "Untitled show" });
    expect(newShow).toHaveBeenLastCalledWith(true);
    expect(screen.queryByRole("button", { name: "Node 1" })).toBeNull();
    expect(screen.queryByRole("button", { name: /Fixture 1, universe/i })).toBeNull();
    expect(screen.getByText("New project")).toBeTruthy();
    menu("File");
    menu("Save project…");
    await screen.findByText("Saved project as New.luma.");
    expect(saveProject).toHaveBeenCalledWith({ project: {
      ...previous, id: expect.not.stringMatching(previous.id), name: "Untitled show",
    } });
  } finally {
    confirm.mockRestore();
  }
});

it("imports an MA2 fixture type without a patch, opens the editor and saves the profile", async () => {
  const input = { start: vi.fn().mockResolvedValue(undefined), read: vi.fn().mockResolvedValue([]), stop: vi.fn().mockResolvedValue(undefined) };
  const name = "Intimidator Wash Zoom 450 IRC";
  const show: Show = {
    profiles: [{
      key: "ma2:fixture-type", name, mode: "14 channel", footprint: 14,
      channels: { intensity: 1, red: 2, green: 3, blue: 4, white: 5 },
    }],
    fixtures: [], warnings: ["One visual property needs review."],
  };
  const saveProject = vi.fn(async () => ({ status: "ok" as const, value: { fileName: "Profile.luma" } }));
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  HTMLDialogElement.prototype.close = function () { this.open = false; };
  render(<Desk input={input} title="Venue" chooseShow={async () => show} projectCommands={{
    new_show_v1: vi.fn(),
    open_project_v1: vi.fn(), save_project_v1: saveProject, export_project_v1: vi.fn(),
    import_pdf_v1: vi.fn(), read_project_pdf_v1: vi.fn(),
  }} />);
  menu("File");
  menu("Import");
  fireEvent.click(screen.getByRole("menuitem", { name: /^MA2 XML/ }));
  fireEvent.click(screen.getByRole("button", { name: "Choose MA2 XML, MVR, or GDTF" }));
  fireEvent.click(await screen.findByRole("button", { name: /^Import fixture type/ }));
  fireEvent.click(await screen.findByRole("button", { name: "Open fixture patch" }));

  const profile = screen.getByLabelText("Profile");
  const option = screen.getByRole<HTMLOptionElement>("option", { name });
  fireEvent.change(profile, { target: { value: option.value } });
  expect(screen.getByLabelText("Mode")).toHaveProperty("value", "14 channel");
  fireEvent.click(screen.getByRole("button", { name: "Add fixture" }));

  menu("File");
  fireEvent.click(screen.getByRole("menuitem", { name: /^Save project/ }));
  await screen.findByText("Saved project as Profile.luma.");
  expect(saveProject).toHaveBeenCalledWith(expect.objectContaining({
    project: expect.objectContaining({
      fixtureTypes: expect.arrayContaining([expect.objectContaining({
        name, modes: [expect.objectContaining({ id: "14 channel", footprint: 14 })],
      })]),
      fixtures: [expect.objectContaining({
        typeId: option.value, modeId: "14 channel", patchBreaks: [expect.objectContaining({ footprint: 14 })],
      })],
    }),
  }));
});
