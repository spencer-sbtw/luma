// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { staleMs } from "../../domain/frames";
import { FixturePlot } from "./FixturePlot";

afterEach(cleanup);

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
