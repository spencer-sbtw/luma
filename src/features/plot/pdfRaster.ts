export const maximumCanvasPixels = 16_000_000;
export const maximumDeviceScale = 2;
const maxEdge = 8192;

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
    maxEdge / Math.max(cssWidth, cssHeight),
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

type Size = { width: number; height: number };

/** Visible crop in unzoomed page CSS units. The PDF transform maps directly to backing pixels. */
export function viewportRaster(
  page: Size, viewport: Size, zoom: number, pan: { x: number; y: number }, dpr: number,
) {
  if (![page.width, page.height, viewport.width, viewport.height, zoom, dpr]
    .every(n => Number.isFinite(n) && n > 0) || !Number.isFinite(pan.x) || !Number.isFinite(pan.y)) return null;
  const left = Math.max(0, -pan.x / zoom);
  const top = Math.max(0, -pan.y / zoom);
  const cssWidth = Math.min(page.width, (viewport.width - pan.x) / zoom) - left;
  const cssHeight = Math.min(page.height, (viewport.height - pan.y) / zoom) - top;
  if (cssWidth <= 0 || cssHeight <= 0) return null;
  const scale = Math.min(
    zoom * dpr,
    maxEdge / Math.max(cssWidth, cssHeight),
    Math.sqrt(maximumCanvasPixels / (cssWidth * cssHeight)),
  );
  const pixelWidth = Math.max(1, Math.floor(cssWidth * scale));
  const pixelHeight = Math.max(1, Math.floor(cssHeight * scale));
  const sx = pixelWidth / cssWidth;
  const sy = pixelHeight / cssHeight;
  const transform = [sx, 0, 0, sy, -left * sx, -top * sy];
  return transform.every(Number.isFinite) ? { left, top, cssWidth, cssHeight, pixelWidth, pixelHeight, transform } : null;
}
