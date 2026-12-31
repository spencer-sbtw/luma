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
  const marker = screen.getByRole("button");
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
  const marker = screen.getByRole("button");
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
  fireEvent.keyDown(back, { key: "Escape" });
  expect(screen.queryByText("Arrange 3 selected")).toBeNull();
});

it("box-selects only the enclosed markers, then supports select all", () => {
  const { container } = render(<MixedPlan />);
  const plane = container.querySelector<HTMLDivElement>(".plot-plane")!;
  const field = plane.parentElement!;
  field.setPointerCapture = vi.fn();
  vi.spyOn(plane, "getBoundingClientRect").mockReturnValue(new DOMRect(50, 20, 500, 500));
  fireEvent.pointerDown(field, { button: 0, isPrimary: true, pointerId: 8, clientX: 50, clientY: 20 });
  fireEvent.pointerMove(field, { pointerId: 8, clientX: 310, clientY: 400 });
  fireEvent.pointerUp(field, { pointerId: 8 });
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


it("sizes fixture and node markers independently, retains selection and restores the view preference", () => {
  const onSelect = vi.fn();
  const props = { fixtures: [fixture], devices: [{ id: "node", name: "Rack", x: 10, y: 20 }],
    onMoveDevices: vi.fn(), frames: [], selectedId: null, onChange: vi.fn(), onSelect };
  const { unmount } = render(<FixturePlot {...props} />);
  const front = screen.getByRole("button", { name: /Front wash/ });
  const rack = screen.getByRole("button", { name: "Rack" });
  fireEvent.change(screen.getByRole("slider", { name: "Fixture size" }), { target: { value: "4" } });
  expect(front.style.getPropertyValue("--plot-marker-size")).toBe("4px");
  expect(front.getAttribute("data-compact")).toBe("true");
  expect(rack.style.getPropertyValue("--plot-marker-size")).toBe("26px");
  fireEvent.change(screen.getByRole("slider", { name: "Node size" }), { target: { value: "44" } });
  expect(rack.style.getPropertyValue("--plot-marker-size")).toBe("44px");
  expect(front.style.left).toBe("95%");
  fireEvent.click(front);
  expect(onSelect).toHaveBeenCalledWith(fixture.id);
  expect(props.onChange).not.toHaveBeenCalled();
  expect(props.onMoveDevices).not.toHaveBeenCalled();
  unmount();
  render(<FixturePlot {...props} readOnly />);
  expect(screen.getByRole("slider", { name: "Fixture size" })).toHaveProperty("value", "4");
  expect(screen.getByRole("slider", { name: "Node size" })).toHaveProperty("value", "44");
});

it("clamps malformed stored marker sizes independently", () => {
  localStorage.setItem("luma.plot.markerSizes.v1", JSON.stringify({ fixture: -50, device: "bad" }));
  render(<MixedPlan />);
  expect(screen.getByRole("slider", { name: "Fixture size" })).toHaveProperty("value", "4");
  expect(screen.getByRole("slider", { name: "Node size" })).toHaveProperty("value", "26");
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
