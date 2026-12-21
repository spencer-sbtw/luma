import { describe, expect, it } from "vitest";
import { maximumCanvasPixels, pageRaster, viewportRaster } from "./pdfRaster";

describe("bounded PDF page rendering", () => {
  it("fits portrait and rotated landscape pages in responsive viewports", () => {
    const portrait = pageRaster(612, 792, 900, 600, 2);
    const landscape = pageRaster(792, 612, 360, 720, 1.5);
    expect(portrait?.cssHeight).toBeLessThanOrEqual(568);
    expect(landscape?.cssWidth).toBeLessThanOrEqual(328);
    expect(portrait?.pixelWidth).toBeGreaterThan(0);
    expect(landscape?.pixelHeight).toBeGreaterThan(0);
  });

  it("caps high-DPI raster memory for oversized synthetic pages", () => {
    const syntheticPages: Array<[number, number]> = [
      [100_000, 75_000], [20_000, 40_000], [1, 200_000],
    ];
    for (const [width, height] of syntheticPages) {
      const raster = pageRaster(width, height, 24_000, 18_000, 8);
      expect(raster).not.toBeNull();
      expect(raster!.pixelWidth * raster!.pixelHeight).toBeLessThanOrEqual(maximumCanvasPixels);
    }
  });

  it("rejects malformed or non-finite page dimensions", () => {
    expect(pageRaster(0, 100, 800, 600)).toBeNull();
    expect(pageRaster(Number.POSITIVE_INFINITY, 100, 800, 600)).toBeNull();
    expect(pageRaster(100, 100, 800, 600, 0)).toBeNull();
  });
});

it("rerasterizes a tight 1600% view without exceeding the GPU pixel budget", () => {
  const enlarged = viewportRaster({ width: 1280, height: 720 },
    { width: 3840, height: 2160 }, 16, { x: -6000, y: -1000 }, 2)!;
  expect(enlarged.left).toBe(375);
  expect(enlarged.cssWidth).toBe(240);
  expect(enlarged.pixelWidth * enlarged.pixelHeight).toBeLessThanOrEqual(maximumCanvasPixels);
  expect(enlarged.transform[0]).toBeGreaterThan(16);
  expect(enlarged.cssWidth).toBeLessThan(1280);
});

it("rasterizes a panned 400% view at device resolution without expanding the entire page", () => {
  const crop = viewportRaster({ width: 1000, height: 800 }, { width: 800, height: 600 }, 4, { x: -400, y: -800 }, 2);
  expect(crop).toMatchObject({
    left: 100, top: 200, cssWidth: 200, cssHeight: 150, pixelWidth: 1600, pixelHeight: 1200,
    transform: [8, 0, 0, 8, -800, -1600],
  });
});

it("clips the detail layer at page edges and caps the pixel budget", () => {
  const page = { width: 5000, height: 4000 };
  expect(viewportRaster(page, page, 4, { x: 6000, y: 0 }, 2)).toBeNull();
  const crop = viewportRaster(page, page, 4, { x: 1000, y: 800 }, 8)!;
  expect(crop.pixelWidth * crop.pixelHeight).toBeLessThanOrEqual(maximumCanvasPixels);
  expect(crop.cssWidth).toBe(1000);
  expect(crop.cssHeight).toBe(800);
});
