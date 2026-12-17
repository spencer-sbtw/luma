import { describe, expect, it } from "vitest";
import { maximumCanvasPixels, pageRaster } from "./pdfRaster";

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
