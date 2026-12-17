export const maximumCanvasPixels = 16_000_000;
export const maximumDeviceScale = 2;

export type PageRaster = {
  cssWidth: number;
  cssHeight: number;
  pixelWidth: number;
  pixelHeight: number;
  scale: number;
};

/** Fit a PDF page and cap its backing store to keep rendering memory bounded. */
export function pageRaster(
  pageWidth: number,
  pageHeight: number,
  containerWidth: number,
  containerHeight: number,
  devicePixelRatio = 1,
): PageRaster | null {
  if (![pageWidth, pageHeight, containerWidth, containerHeight, devicePixelRatio]
    .every(Number.isFinite) || pageWidth <= 0 || pageHeight <= 0 ||
    containerWidth <= 0 || containerHeight <= 0 || devicePixelRatio <= 0) return null;

  const fitScale = Math.min(
    Math.max(1, containerWidth - 32) / pageWidth,
    Math.max(1, containerHeight - 32) / pageHeight,
  );
  const cssWidth = pageWidth * fitScale;
  const cssHeight = pageHeight * fitScale;
  const scale = Math.min(
    Math.max(1, devicePixelRatio),
    maximumDeviceScale,
    Math.sqrt(maximumCanvasPixels / (cssWidth * cssHeight)),
  );
  if (!Number.isFinite(scale) || scale <= 0) return null;
  return {
    cssWidth,
    cssHeight,
    pixelWidth: Math.max(1, Math.floor(cssWidth * scale)),
    pixelHeight: Math.max(1, Math.floor(cssHeight * scale)),
    scale,
  };
}
