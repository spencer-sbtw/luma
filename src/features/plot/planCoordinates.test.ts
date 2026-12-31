import { describe, expect, it } from "vitest";
import { planToScreen, screenToPlan, type PlotTransform } from "./planCoordinates";

describe("canonical PDF page coordinates", () => {
  it.each([
    { pageWidth: 612, pageHeight: 792, zoom: 1, panX: 0, panY: 0 },
    { pageWidth: 1224, pageHeight: 1584, zoom: 2.4, panX: -180, panY: 63 },
    { pageWidth: 841, pageHeight: 595, zoom: 0.65, panX: 240, panY: -35 },
    // PDF.js reports the post-rotation viewport dimensions for a quarter turn.
    { pageWidth: 792, pageHeight: 612, zoom: 1.7, panX: -20, panY: 90 },
  ] satisfies PlotTransform[])("round-trips normalized page points at $zoom zoom", transform => {
    const viewport = { left: 47, top: 113, width: 640, height: 480 };
    for (const point of [{ x: 0, y: 0 }, { x: 0.21, y: 0.87 }, { x: 1, y: 1 }]) {
      const screen = planToScreen(point, viewport, transform);
      expect(screenToPlan(screen, viewport, transform)).toEqual({
        x: expect.closeTo(point.x, 10),
        y: expect.closeTo(point.y, 10),
      });
    }
  });

  it("keeps coordinates independent of page switches and viewport reloads", () => {
    const persisted = { x: 0.375, y: 0.72 };
    const first = planToScreen(persisted, { left: 0, top: 0, width: 900, height: 600 }, {
      pageWidth: 700, pageHeight: 500, zoom: 1, panX: 0, panY: 0,
    });
    const second = planToScreen(persisted, { left: 0, top: 0, width: 320, height: 700 }, {
      pageWidth: 500, pageHeight: 700, zoom: 1.8, panX: 80, panY: -40,
    });
    expect(first).not.toEqual(second);
    expect(screenToPlan(second, { left: 0, top: 0, width: 320, height: 700 }, {
      pageWidth: 500, pageHeight: 700, zoom: 1.8, panX: 80, panY: -40,
    })!.x).toBeCloseTo(persisted.x, 12);
    expect(screenToPlan(second, { left: 0, top: 0, width: 320, height: 700 }, {
      pageWidth: 500, pageHeight: 700, zoom: 1.8, panX: 80, panY: -40,
    })!.y).toBeCloseTo(persisted.y, 12);
  });

  it("rejects invalid viewports and clamps zoom to bounded limits", async () => {
    const { clampZoom } = await import("./planCoordinates");
    expect(screenToPlan({ x: 0, y: 0 }, { left: 0, top: 0, width: 0, height: 10 }, {
      pageWidth: 10, pageHeight: 10, zoom: 1, panX: 0, panY: 0,
    })).toBeNull();
    expect(clampZoom(0.01)).toBe(0.5);
    expect(clampZoom(8)).toBe(8);
    expect(clampZoom(20)).toBe(20);
    expect(clampZoom(100)).toBe(20);
  });
});
