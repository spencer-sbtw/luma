// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useMemo, useState } from "react";
import { afterEach, beforeEach, describe, expect, it, vi } from "vitest";
import { PdfPlanPlot } from "./PdfPlanPlot";
import type { PlanPageV1, PlacementV1 } from "./pdfPlanTypes";

it("aligns a PDF mixed selection without changing metadata or an unselected marker", async () => {
  const node = { ...placement, target: { kind: "device" as const, id: "rack" }, x: 0.75, y: 0.3 };
  const other = { ...node, target: { ...node.target, id: "other" } };
  const changed = vi.fn();
  render(<PdfPlanPlot page={pageOne} placements={[placement, node, other]} onPlacementsChanged={changed}
    labels={[{ target: placement.target, label: "Wash" }, { target: node.target, label: "Rack" }]}
    assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }} />);
  const wash = await screen.findByRole("button", { name: "Wash" });
  const rack = screen.getByRole("button", { name: "Rack" });
  fireEvent.click(wash);
  fireEvent.click(rack, { metaKey: true });
  fireEvent.contextMenu(wash);
  expect(screen.getByText("Spread evenly vertically")).toHaveProperty("disabled", true);
  fireEvent.click(screen.getByText("Align right"));
  expect(changed).toHaveBeenCalledWith([{ ...placement, x: 0.75 }, node, other]);
});
const pdf = vi.hoisted(() => ({
  getDocument: vi.fn(),
  workerOptions: { workerSrc: "" },
}));

vi.mock("pdfjs-dist", () => ({
  GlobalWorkerOptions: pdf.workerOptions,
  getDocument: pdf.getDocument,
}));

afterEach(() => {
  cleanup();
  localStorage.clear();
  vi.restoreAllMocks();
  vi.unstubAllGlobals();
});

beforeEach(() => {
  pdf.getDocument.mockClear();
  const page = {
    getViewport: vi.fn(({ scale }: { scale: number }) => ({ width: 600 * scale, height: 400 * scale })),
    render: vi.fn(() => ({ promise: Promise.resolve(), cancel: vi.fn() })),
    cleanup: vi.fn(),
  };
  const document = {
    numPages: 2,
    getPage: vi.fn(() => Promise.resolve(page)),
    destroy: vi.fn(() => Promise.resolve()),
  };
  pdf.getDocument.mockReturnValue({
    promise: Promise.resolve(document),
    destroy: vi.fn(() => Promise.resolve()),
  });
  vi.stubGlobal("ResizeObserver", class {
    constructor(private callback: ResizeObserverCallback) {}
    observe() {
      this.callback([{ contentRect: { width: 800, height: 600 } } as ResizeObserverEntry], this as unknown as ResizeObserver);
    }
    disconnect() {}
    unobserve() {}
  });
  vi.stubGlobal("requestAnimationFrame", (callback: FrameRequestCallback) => window.setTimeout(() => callback(0), 0));
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({
    fillStyle: "",
    fillRect: vi.fn(),
    clearRect: vi.fn(),
  } as unknown as CanvasRenderingContext2D);
});

const pageOne: PlanPageV1 = { id: "page-one", assetId: "asset-one", pageIndex: 0 };
const pageTwo: PlanPageV1 = { id: "page-two", assetId: "asset-two", pageIndex: 0 };
const placement: PlacementV1 = {
  target: { kind: "fixture", id: "fixture-one" },
  pageId: pageOne.id, x: 0.25, y: 0.4, rotationDeg: 90,
};

function TestHost({ onPlacementsChanged }: { onPlacementsChanged: (items: PlacementV1[]) => void }) {
  const [page, setPage] = useState(pageOne);
  const assets = useMemo(() => ({
    readPdf: vi.fn(async () => new Uint8Array([37, 80, 68, 70])),
  }), []);
  return (
    <PdfPlanPlot
      page={page}
      pages={[pageOne, pageTwo]}
      placements={page.id === pageOne.id ? [placement] : []}
      assets={assets}
      labels={[{ target: placement.target, label: "Front wash" }]}
      onPlacementsChanged={onPlacementsChanged}
      onPageChange={setPage}
    />
  );
}

describe("PDF plan plot", () => {
  it("shows live levels and selects the same fixture on a PDF", async () => {
    const onSelect = vi.fn();
    const fixture = {
      id: placement.target.id, name: "Front wash", profileId: "rgb", modeId: "rgb",
      universe: 2, address: 2, x: 25, y: 40,
    };
    render(<PdfPlanPlot page={pageOne} placements={[placement]}
      assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }}
      fixtures={[fixture]} frames={[{ universe: 2, ageMs: 1, slots: [0, 255, 90, 40] }]}
      selectedId={fixture.id} onSelect={onSelect} onPlacementsChanged={vi.fn()} />);
    const marker = await screen.findByRole("button", { name: /Front wash.*Peak 100%.*RGB 255 \/ 90 \/ 40/ });
    expect(marker.getAttribute("aria-pressed")).toBe("true");
    fireEvent.click(marker);
    expect(onSelect).toHaveBeenCalledWith(fixture.id);
  });

  it("renders a bounded local PDF page behind canonical, keyboard-movable placements", async () => {
    const changed = vi.fn();
    render(<TestHost onPlacementsChanged={changed} />);
    const marker = await screen.findByRole("button", { name: "Front wash" });
    expect(document.querySelector(".pdf-plan-canvas")).toBeTruthy();
    expect(pdf.getDocument).toHaveBeenCalledWith(expect.objectContaining({
      disableAutoFetch: true,
      disableStream: true,
      enableXfa: false,
      isEvalSupported: false,
    }));

    fireEvent.keyDown(marker, { key: "ArrowRight" });
    expect(changed).toHaveBeenCalledWith([{ ...placement, x: 0.252 }]);
  });

  it("navigates through the host's stable page list and loads the selected asset", async () => {
    const changed = vi.fn();
    const { getByRole, container } = render(<TestHost onPlacementsChanged={changed} />);
    await screen.findByRole("button", { name: "Front wash" });
    fireEvent.click(getByRole("button", { name: "Next PDF page" }));
    await waitFor(() => expect(container.querySelector(".pdf-plan-canvas")).toBeTruthy());
    await waitFor(() => expect(pdf.getDocument).toHaveBeenCalledTimes(2));
    expect(screen.getByText("Page 2 of 2")).toBeTruthy();
  });
});

it("renders without a frame callback and moves selected node dots on the PDF", async () => {
  vi.stubGlobal("requestAnimationFrame", vi.fn());
  const onSelect = vi.fn();
  const changed = vi.fn();
  const node = { ...placement, target: { kind: "device" as const, id: "truss" } };
  render(<PdfPlanPlot page={pageOne} placements={[node]} selectedId="truss" onSelect={onSelect}
    assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }}
    labels={[{ target: node.target, label: "Truss", detail: "Port A" }]} onPlacementsChanged={changed} />);
  const dot = await screen.findByRole("button", { name: "Truss, Port A" });
  expect(dot.getAttribute("aria-pressed")).toBe("true");
  fireEvent.keyDown(dot, { key: "ArrowRight" });
  expect(onSelect).toHaveBeenCalledWith("truss");
  expect(changed).toHaveBeenCalledWith([{ ...node, x: 0.252 }]);
});



it("resizes selected PDF markers with the wheel, but lock mode zooms and prevents edits/placement", async () => {
  const node = { ...placement, target: { kind: "device" as const, id: "rack" }, x: .75 };
  const changed = vi.fn(), resize = vi.fn(), place = vi.fn();
  const props = { page: pageOne, placements: [placement, node], onPlacementsChanged: changed, onResizeMarkers: resize,
    onPlaceTarget: place, selectedId: node.target.id,
    labels: [{ target: placement.target, label: "Wash" }, { target: node.target, label: "Rack", markerSize: 12 }],
    assets: { readPdf: async () => new Uint8Array([37, 80, 68, 70]) } };
  const { rerender } = render(<PdfPlanPlot {...props} />);
  const rack = await screen.findByRole("button", { name: "Rack" });
  expect(rack.style.getPropertyValue("--plot-marker-size")).toBe("12px");
  fireEvent.wheel(rack, { deltaY: -1 });
  expect(resize).toHaveBeenCalledWith({ rack: 14 });
  rerender(<PdfPlanPlot {...props} layoutLocked />);
  expect(screen.queryByRole("button", { name: "Place node" })).toBeNull();
  fireEvent.wheel(rack, { deltaY: -1 });
  fireEvent.keyDown(rack, { key: "ArrowRight" });
  expect(rack.style.transform).toContain("scale(0.892");
  expect(rack.style.left).toBe("75%");
  expect(resize).toHaveBeenCalledTimes(1);
  expect(changed).not.toHaveBeenCalled();
  expect(place).not.toHaveBeenCalled();
});

it("does not revive hidden fixture placements via fallback and preserves them during edits", async () => {
  const hidden = { ...placement, target: { kind: "fixture" as const, id: "hidden" }, x: .6 };
  const changed = vi.fn();
  const visible = { id: placement.target.id, name: "Visible", profileId: "rgb", modeId: "rgb",
    universe: 2, address: 2, x: 25, y: 40, rotationDeg: 45 };
  const hiddenFixture = { ...visible, id: "hidden", name: "Hidden", hiddenFromPlot: true };
  render(<PdfPlanPlot page={pageOne} placements={[placement, hidden]} fixtures={[visible, hiddenFixture]}
    onPlacementsChanged={changed} assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }} />);
  const wash = await screen.findByRole("button", { name: /Visible/ });
  expect(screen.queryByRole("button", { name: /Hidden|hidden/ })).toBeNull();
  expect(wash.style.transform).toContain("rotate(90deg)");
  expect(wash.querySelector<HTMLElement>(".plot-fixture-symbol")?.style.transform).toBe("rotate(45deg)");
  fireEvent.keyDown(wash, { key: "ArrowRight" });
  expect(changed).toHaveBeenCalledWith([{ ...placement, x: 0.252 }, hidden]);
});


it("right-drag selects, stationary right-click opens the menu, and left-drag pans a PDF", async () => {
  const rack = { ...placement, target: { kind: "device" as const, id: "rack" }, x: .75, y: .4 };
  const changed = vi.fn();
  const { container } = render(<PdfPlanPlot page={pageOne} placements={[placement, rack]}
    labels={[{ target: placement.target, label: "Wash" }, { target: rack.target, label: "Rack" }]}
    onPlacementsChanged={changed} assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }} />);
  const wash = await screen.findByRole("button", { name: "Wash" });
  const plane = container.querySelector<HTMLDivElement>(".pdf-plan-surface")!;
  const field = container.querySelector<HTMLDivElement>(".pdf-plan-field")!;
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 600, 400));
  field.setPointerCapture = vi.fn();
  fireEvent.pointerDown(wash, { button: 2, pointerId: 1, isPrimary: true, clientX: 100, clientY: 100 });
  fireEvent.pointerMove(field, { pointerId: 1, clientX: 500, clientY: 200 });
  fireEvent.pointerUp(field, { pointerId: 1, button: 2, clientX: 500, clientY: 200 });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Resize selection/ })).toHaveLength(8);
  fireEvent.contextMenu(field, { clientX: 500, clientY: 200 });
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.pointerDown(field, { button: 2, pointerId: 2, isPrimary: true, clientX: 200, clientY: 150 });
  fireEvent.pointerUp(field, { pointerId: 2, button: 2, clientX: 200, clientY: 150 });
  expect(screen.getByRole("menu")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.pointerDown(field, { button: 0, pointerId: 3, isPrimary: true, clientX: 200, clientY: 150 });
  fireEvent.pointerMove(field, { pointerId: 3, clientX: 230, clientY: 200 });
  fireEvent.pointerUp(field, { pointerId: 3, button: 0, clientX: 230, clientY: 200 });
  expect(plane.style.transform).toContain("translate3d(30px, 50px, 0)");
  expect(changed).not.toHaveBeenCalled();
});

it("preserves PDF selection through a round-trip pan and clears all on a stationary blank click", async () => {
  const node = { ...placement, target: { kind: "device" as const, id: "rack" }, x: .75 };
  const onSelect = vi.fn(), onSelectionChange = vi.fn();
  const { container } = render(<PdfPlanPlot page={pageOne} placements={[placement, node]}
    labels={[{ target: placement.target, label: "Wash" }, { target: node.target, label: "Rack" }]}
    assets={{ readPdf: async () => new Uint8Array([37, 80, 68, 70]) }}
    onPlacementsChanged={vi.fn()} onSelect={onSelect} onSelectionChange={onSelectionChange} />);
  const wash = await screen.findByRole("button", { name: "Wash" });
  const rack = screen.getByRole("button", { name: "Rack" });
  const field = container.querySelector<HTMLDivElement>(".pdf-plan-field")!;
  field.setPointerCapture = vi.fn();
  fireEvent.click(wash);
  fireEvent.click(rack, { shiftKey: true });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  fireEvent.pointerDown(field, { pointerId: 1, button: 0, isPrimary: true, clientX: 20, clientY: 20 });
  fireEvent.pointerMove(field, { pointerId: 1, clientX: 40, clientY: 20 });
  fireEvent.pointerMove(field, { pointerId: 1, clientX: 20, clientY: 20 });
  fireEvent.pointerUp(field, { pointerId: 1, button: 0, clientX: 20, clientY: 20 });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  fireEvent.pointerDown(field, { pointerId: 2, button: 0, isPrimary: true, clientX: 20, clientY: 20 });
  fireEvent.pointerUp(field, { pointerId: 2, button: 0, clientX: 20, clientY: 20 });
  expect(onSelect).toHaveBeenLastCalledWith(null);
  expect(onSelectionChange).toHaveBeenLastCalledWith([]);
  expect(wash.getAttribute("aria-pressed")).toBe("false");
  expect(rack.getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText("Arrange 2 selected")).toBeNull();
});
