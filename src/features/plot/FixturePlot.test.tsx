// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { staleMs } from "../../domain/frames";
import { useState } from "react";
import { FixturePlot } from "./FixturePlot";

afterEach(() => { cleanup(); localStorage.clear(); });

const fixture = {
  id: "wash", name: "Front wash", profileId: "rgb", modeId: "rgb",
  universe: 2, address: 2, x: 95, y: 30,
};
const frame = { universe: 2, ageMs: 1, slots: [0, 255, 90, 40] };

it("shows the matching universe and clears the light when data expires", () => {
  const props = {
    fixtures: [fixture], selectedId: fixture.id, onChange: vi.fn(), onSelect: vi.fn(),
  };
  const { rerender } = render(<FixturePlot {...props} frames={[{ ...frame, universe: 1 }]} />);
  const marker = screen.getByRole("button", { name: /Front wash.*Missing/ });
  rerender(<FixturePlot {...props} frames={[frame]} />);
  expect(marker.getAttribute("aria-label")).toContain("Peak 100% · RGB 255 / 90 / 40");
  rerender(<FixturePlot {...props} frames={[{ ...frame, ageMs: staleMs }]} />);
  expect(marker.getAttribute("aria-label")).toContain("Stale");
  expect(marker.querySelector(".plot-lamp")?.getAttribute("style")).toBeFalsy();
  expect(props.onChange).not.toHaveBeenCalled();
});

it("selects and moves by keyboard within the plot bounds without changing the patch", () => {
  const onChange = vi.fn();
  const onSelect = vi.fn();
  render(<FixturePlot fixtures={[fixture]} selectedId={null} frames={[]}
    onChange={onChange} onSelect={onSelect} />);
  const marker = screen.getByRole("button", { name: /Front wash/ });
  fireEvent.click(marker);
  expect(onSelect).toHaveBeenCalledWith(fixture.id);
  fireEvent.keyDown(marker, { key: "ArrowRight" });
  expect(onChange).toHaveBeenLastCalledWith([fixture]);
  fireEvent.keyDown(marker, { key: "ArrowDown" });
  expect(onChange).toHaveBeenLastCalledWith([{ ...fixture, y: 31 }]);
});

it("preserves the grab offset across different plot sizes", () => {
  const onChange = vi.fn();
  render(<FixturePlot fixtures={[fixture]} selectedId={null} frames={[]}
    onChange={onChange} onSelect={vi.fn()} />);
  const marker = screen.getByRole("button", { name: /Front wash/ });
  marker.setPointerCapture = vi.fn();
  const bounds = vi.spyOn(marker.parentElement!, "getBoundingClientRect");
  for (const width of [300, 1200]) {
    bounds.mockReturnValue(new DOMRect(0, 0, width, 400));
    fireEvent.pointerDown(marker, {
      isPrimary: true, button: 0, pointerId: 1, clientX: 0.95 * width - 5, clientY: 125,
    });
    fireEvent.pointerMove(marker, { pointerId: 1, clientX: 0.75 * width - 5, clientY: 225 });
    expect(onChange).toHaveBeenLastCalledWith([{ ...fixture, x: 75, y: 55 }]);
    fireEvent.lostPointerCapture(marker);
  }
});

it("selects and moves a labelled node independently of the fixture patch", () => {
  const onSelect = vi.fn();
  const onMoveDevices = vi.fn();
  const onChange = vi.fn();
  render(<FixturePlot devices={[{ id: "node", name: "Truss", detail: "Port A", x: 45, y: 99 }]}
    selectedId="node" fixtures={[]} frames={[]} onSelect={onSelect} onChange={onChange} onMoveDevices={onMoveDevices} />);
  const dot = screen.getByRole("button", { name: "Truss, Port A" });
  expect(dot.getAttribute("aria-pressed")).toBe("true");
  fireEvent.keyDown(dot, { key: "ArrowDown" });
  expect(onSelect).toHaveBeenCalledWith("node");
  expect(onMoveDevices).toHaveBeenCalledWith({ node: { x: 45, y: 100 } });
  expect(onChange).not.toHaveBeenCalled();
});

function MixedPlan() {
  const [fixtures, update] = useState([{ ...fixture, x: 20 }, { ...fixture, id: "back", name: "Back", x: 80, y: 60 }]);
  const [node, move] = useState({ id: "node", name: "Rack", x: 45, y: 55 });
  const [selectedId, select] = useState<string | null>(null);
  return <FixturePlot fixtures={fixtures} devices={[node]} frames={[]} selectedId={selectedId}
    onSelect={select} onChange={update} onMoveDevices={updates => move({ ...node, ...updates.node! })} />;
}

it("selects a mixed group and preserves spacing during drag, alignment and distribution", () => {
  render(<MixedPlan />);
  const front = screen.getByRole("button", { name: /Front wash/ });
  const back = screen.getByRole("button", { name: /Back,/ });
  const rack = screen.getByRole("button", { name: "Rack" });
  fireEvent.click(front);
  fireEvent.click(rack, { shiftKey: true });
  fireEvent.click(back, { ctrlKey: true });
  expect(screen.getByText("Arrange 3 selected")).toBeTruthy();
  front.setPointerCapture = vi.fn();
  vi.spyOn(front.parentElement!, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 500));
  fireEvent.pointerDown(front, { pointerId: 1, button: 0, isPrimary: true, clientX: 100, clientY: 150 });
  fireEvent.pointerMove(front, { pointerId: 1, clientX: 150, clientY: 150 });
  fireEvent.pointerUp(front, { pointerId: 1 });
  expect([front, rack, back].map(el => el.style.left)).toEqual(["30%", "55%", "90%"]);
  fireEvent.contextMenu(rack);
  fireEvent.keyDown(screen.getByText("Align top"), { key: "Escape" });
  expect(screen.queryByRole("menu")).toBeNull();
  expect(screen.getByText("Arrange 3 selected")).toBeTruthy();
  fireEvent.contextMenu(rack);
  fireEvent.click(screen.getByText("Spread evenly horizontally"));
  expect(rack.style.left).toBe("60%");
  fireEvent.keyDown(back, { shiftKey: true, key: "F10" });
  fireEvent.click(screen.getByText("Align top"));
  expect([front, rack, back].map(el => el.style.top)).toEqual(["30%", "30%", "30%"]);
  expect(screen.getAllByRole("button", { name: /^Resize selection/ })).toHaveLength(8);
  fireEvent.keyDown(back, { key: "Escape" });
  expect(screen.queryByText("Arrange 3 selected")).toBeNull();
});

it("box-selects only the enclosed markers, then supports select all", () => {
  const { container } = render(<MixedPlan />);
  const plane = container.querySelector<HTMLDivElement>(".plot-plane")!;
  const field = plane.parentElement!;
  field.setPointerCapture = vi.fn();
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 20, 500, 500));
  fireEvent.pointerDown(field, { button: 2, isPrimary: true, pointerId: 8, clientX: 50, clientY: 20 });
  fireEvent.pointerMove(field, { pointerId: 8, clientX: 310, clientY: 400 });
  fireEvent.pointerUp(field, { pointerId: 8, button: 2, clientX: 310, clientY: 400 });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  expect(screen.getAllByRole("button", { name: /^Resize selection/ })).toHaveLength(8);
  fireEvent.contextMenu(field, { button: 2, clientX: 310, clientY: 400 });
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.pointerDown(field, { button: 2, isPrimary: true, pointerId: 9, clientX: 310, clientY: 400 });
  fireEvent.contextMenu(field, { button: 2, clientX: 310, clientY: 400 });
  expect(screen.queryByRole("menu")).toBeNull();
  fireEvent.pointerUp(field, { button: 2, pointerId: 9, clientX: 310, clientY: 400 });
  expect(screen.getByRole("menu")).toBeTruthy();
  fireEvent.contextMenu(field, { button: 2, clientX: 310, clientY: 400 });
  expect(screen.getByRole("menu")).toBeTruthy();
  fireEvent.keyDown(screen.getByRole("menu"), { key: "Escape" });
  fireEvent.pointerDown(field, { button: 0, isPrimary: true, pointerId: 10, clientX: 50, clientY: 20 });
  fireEvent.pointerMove(field, { pointerId: 10, clientX: 100, clientY: 60 });
  fireEvent.pointerUp(field, { pointerId: 10, clientX: 100, clientY: 60 });
  expect(plane.style.transform).toContain("translate3d(50px, 40px, 0)");
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  fireEvent.keyDown(field, { key: "a", metaKey: true });
  expect(screen.getByText("Arrange 3 selected")).toBeTruthy();
});

it("does not restore a former group when the inspector returns to its last item", () => {
  const props = { fixtures: [fixture], devices: [{ id: "node", name: "Rack", x: 10, y: 20 }],
    onMoveDevices: vi.fn(), frames: [], onChange: vi.fn(), onSelect: vi.fn() };
  function Host() {
    const [active, select] = useState<string | null>(fixture.id);
    return <>
      <button onClick={() => select(null)}>Deselect</button>
      <button onClick={() => select("node")}>Inspect rack</button>
      <FixturePlot {...props} selectedId={active} onSelect={select} />
    </>;
  }
  render(<Host />);
  fireEvent.click(screen.getByText("Rack"), { shiftKey: true });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  fireEvent.click(screen.getByText("Deselect"));
  fireEvent.click(screen.getByText("Inspect rack"));
  expect(screen.queryByText("Arrange 2 selected")).toBeNull();
});



it("resizes only selected markers via wheel and leaves canonical placement unchanged", () => {
  const resize = vi.fn();
  const props = { fixtures: [{ ...fixture, markerSize: 6 }], devices: [{ id: "node", name: "Rack", x: 10, y: 20, markerSize: 44 }],
    onResizeMarkers: resize, onMoveDevices: vi.fn(), frames: [], selectedId: fixture.id, onChange: vi.fn(), onSelect: vi.fn() };
  const { rerender } = render(<FixturePlot {...props} />);
  const front = screen.getByRole("button", { name: /Front wash/ });
  const rack = screen.getByRole("button", { name: "Rack" });
  expect(front.style.getPropertyValue("--plot-marker-size")).toBe("6px");
  expect(rack.style.getPropertyValue("--plot-marker-size")).toBe("44px");
  fireEvent.wheel(front, { deltaY: 1 });
  expect(resize).toHaveBeenCalledWith({ [fixture.id]: 4 });
  fireEvent.wheel(rack, { deltaY: -1 });
  expect(resize).toHaveBeenCalledTimes(1);
  expect(front.style.left).toBe("95%");
  expect(props.onChange).not.toHaveBeenCalled();
  expect(props.onMoveDevices).not.toHaveBeenCalled();
  rerender(<FixturePlot {...props} layoutLocked />);
  fireEvent.wheel(front, { deltaY: -1 });
  fireEvent.keyDown(front, { key: "ArrowDown" });
  expect(resize).toHaveBeenCalledTimes(1);
  expect(props.onChange).not.toHaveBeenCalled();
  expect(front.style.transform).not.toContain("scale(1)");
  expect(screen.queryByRole("slider")).toBeNull();
});

it("zooms the blank grid to 2000%, keeping marker sizes and canonical positions", () => {
  render(<FixturePlot fixtures={[fixture]} frames={[]} selectedId={null} onSelect={vi.fn()} onChange={vi.fn()} />);
  const marker = screen.getByRole("button", { name: /Front wash/ });
  const zoom = screen.getByRole("button", { name: "Zoom in" });
  for (let i = 0; i < 30; i++) fireEvent.click(zoom);
  expect(screen.getByText("2000%")).toBeTruthy();
  expect(zoom).toHaveProperty("disabled", true);
  expect(marker.style.left).toBe("95%");
  expect(marker.style.transform).toContain("scale(0.05)");
  fireEvent.click(screen.getByRole("button", { name: "Fit" }));
  expect(screen.getByText("100%")).toBeTruthy();
});

it("previews a bounding-handle resize, commits once on release, and reports selection changes only", () => {
  const onSelectionChange = vi.fn();
  const changed = vi.fn();
  function Host() {
    const [current, setCurrent] = useState([{ ...fixture, x: 20, y: 30 }, { ...fixture, id: "back", name: "Back", x: 60, y: 50 }]);
    const [active, setActive] = useState<string | null>(null);
    return <FixturePlot fixtures={current} frames={[]} selectedId={active} onSelect={setActive}
      onSelectionChange={onSelectionChange} onChange={next => { changed(next); setCurrent(next); }} />;
  }
  const { container } = render(<Host />);
  const front = screen.getByRole("button", { name: /Front wash/ });
  const back = screen.getByRole("button", { name: /Back,/ });
  fireEvent.click(front);
  fireEvent.click(back, { shiftKey: true });
  expect(onSelectionChange).toHaveBeenLastCalledWith(["wash", "back"]);
  const calls = onSelectionChange.mock.calls.length;
  const handle = screen.getByRole("button", { name: "Resize selection bottom right" });
  handle.setPointerCapture = vi.fn();
  const plane = container.querySelector<HTMLDivElement>(".plot-plane")!;
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 500));
  fireEvent.pointerDown(handle, { button: 0, isPrimary: true, pointerId: 1, clientX: 300, clientY: 250 });
  fireEvent.pointerMove(handle, { pointerId: 1, clientX: 350, clientY: 300 });
  expect(back.style.left).toBe("70%");
  expect(changed).not.toHaveBeenCalled();
  fireEvent.pointerUp(handle, { pointerId: 1, clientX: 350, clientY: 300 });
  expect(changed).toHaveBeenCalledTimes(1);
  expect(changed.mock.calls[0]![0][1]).toMatchObject({ x: 70, y: 60 });
  expect(onSelectionChange).toHaveBeenCalledTimes(calls);
});

it("renders mapped pixel cells and approximate movement, rotating the symbol and hiding only requested fixtures", () => {
  const mode = { id: "moving-pixels", name: "Moving pixels", footprint: 8,
    channels: { pan: 1, tilt: 2 }, pixels: [{ red: 3, green: 4, blue: 5 }, { red: 6, green: 7, blue: 8 }] };
  const visible = { ...fixture, profileId: "moving", modeId: mode.id, rotationDeg: 90 };
  const hidden = { ...fixture, id: "hidden", name: "Hidden fixture", hiddenFromPlot: true };
  const { container } = render(<FixturePlot fixtures={[visible, hidden]}
    library={[{ id: "moving", name: "Moving", modes: [mode] }]}
    frames={[{ universe: 2, ageMs: 0, slots: [0, 255, 0, 255, 0, 0, 0, 255, 0] }]}
    selectedId={null} onSelect={vi.fn()} onChange={vi.fn()} />);
  const mark = screen.getByRole("button", { name: /Front wash.*Approx. direction/ });
  expect(screen.queryByRole("button", { name: /Hidden fixture/ })).toBeNull();
  expect(mark.querySelector<HTMLElement>(".plot-fixture-symbol")?.style.transform).toBe("rotate(90deg)");
  expect([...container.querySelectorAll<HTMLElement>(".plot-pixel")].map(pixel => pixel.style.background)).toEqual(["rgb(255, 0, 0)", "rgb(0, 255, 0)"]);
  expect(mark.querySelector(".plot-direction circle")?.getAttribute("cx")).toBe("100");
});

it("clears single and mixed selections on blank left-click without clearing on a pan or marker click", () => {
  const { container } = render(<MixedPlan />);
  const field = container.querySelector<HTMLDivElement>(".plot-field")!;
  const plane = container.querySelector<HTMLDivElement>(".plot-plane")!;
  const front = screen.getByRole("button", { name: /Front wash/ });
  const back = screen.getByRole("button", { name: /Back,/ });
  field.setPointerCapture = vi.fn();
  front.setPointerCapture = vi.fn();
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(new DOMRect(0, 0, 500, 500));
  function press(button: number, x: number, y: number) {
    fireEvent.pointerDown(field, { pointerId: 4, isPrimary: true, button, clientX: x, clientY: y });
  }
  function release(button: number, x: number, y: number) {
    fireEvent.pointerUp(field, { pointerId: 4, button, clientX: x, clientY: y });
  }
  fireEvent.click(front);
  fireEvent.click(back, { shiftKey: true });
  fireEvent.click(front, { detail: 1 });
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  press(0, 20, 20);
  fireEvent.pointerMove(field, { pointerId: 4, clientX: 60, clientY: 40 });
  fireEvent.pointerMove(field, { pointerId: 4, clientX: 20, clientY: 20 });
  release(0, 20, 20);
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  press(1, 20, 20);
  release(1, 20, 20);
  expect(screen.getByText("Arrange 2 selected")).toBeTruthy();
  press(0, 20, 20);
  release(0, 21, 20);
  expect(front.getAttribute("aria-pressed")).toBe("false");
  expect(back.getAttribute("aria-pressed")).toBe("false");
  expect(screen.queryByText("Arrange 2 selected")).toBeNull();
  fireEvent.click(front);
  press(0, 20, 20);
  release(0, 20, 20);
  expect(front.getAttribute("aria-pressed")).toBe("false");
});

it("deselects on blank click when the layout is locked and reports an empty selection", () => {
  const onSelect = vi.fn(), onSelectionChange = vi.fn();
  const { container } = render(<FixturePlot fixtures={[fixture]} frames={[]} selectedId={fixture.id}
    layoutLocked onSelect={onSelect} onSelectionChange={onSelectionChange} onChange={vi.fn()} />);
  const field = container.querySelector<HTMLDivElement>(".plot-field")!;
  field.setPointerCapture = vi.fn();
  fireEvent.pointerDown(field, { pointerId: 1, button: 0, isPrimary: true, clientX: 50, clientY: 20 });
  fireEvent.pointerUp(field, { pointerId: 1, button: 0, clientX: 50, clientY: 20 });
  expect(onSelect).toHaveBeenLastCalledWith(null);
});
