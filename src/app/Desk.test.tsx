// @vitest-environment jsdom
import { act, cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { Desk } from "./Desk";
import type { Show } from "../domain/show";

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
  fireEvent.click(screen.getByRole("button", { name: /Choose MA2 XML/ }));
  await screen.findByText("Import preview");
  fireEvent.change(screen.getByLabelText("sACN universe for Stage wash"), { target: { value: "12" } });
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
  expect(container.querySelector(".plan-empty")).toBeTruthy();
  const fileMenu = screen.getByRole("menuitem", { name: "File" });
  fireEvent.keyDown(fileMenu, { key: "Enter" });
  expect(screen.getByRole("menuitem", { name: "Import PDF plan…" })).toBeTruthy();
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
    open_project_v1: openProject,
    save_project_v1: saveProject,
    export_project_v1: exportProject,
    import_pdf_v1: importPdf,
    read_project_pdf_v1: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  };
  vi.spyOn(window, "confirm").mockReturnValue(false);
  render(<Desk input={input} title="Venue" projectCommands={projectCommands}>{null}</Desk>);

  fireEvent.click(screen.getByRole("menuitem", { name: "File" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Import PDF plan…" }));
  await screen.findByText(/PDF staged locally/);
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
