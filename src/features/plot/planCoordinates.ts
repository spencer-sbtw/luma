export type PlanPoint = { x: number; y: number };
export type PlotViewport = {
  left: number;
  top: number;
  width: number;
  height: number;
};
export type PlotTransform = {
  pageWidth: number;
  pageHeight: number;
  zoom: number;
  panX: number;
  panY: number;
};

export const minimumZoom = 0.5;
export const maximumZoom = 16;

export function clampZoom(value: number) {
  return Math.max(minimumZoom, Math.min(maximumZoom, value));
}

/**
 * Coordinates are normalized against the displayed page box. PDF.js applies
 * crop and page rotation before this boundary, so saved points stay independent
 * of page pixels, zoom, and device scale.
 */
export function screenToPlan(
  screen: PlanPoint,
  viewport: PlotViewport,
  transform: PlotTransform,
): PlanPoint | null {
  if (
    !Number.isFinite(screen.x) || !Number.isFinite(screen.y) ||
    !Number.isFinite(viewport.width) || !Number.isFinite(viewport.height) ||
    viewport.width <= 0 || viewport.height <= 0 ||
    !Number.isFinite(transform.pageWidth) || !Number.isFinite(transform.pageHeight) ||
    transform.pageWidth <= 0 || transform.pageHeight <= 0 ||
    !Number.isFinite(transform.zoom) || transform.zoom <= 0
  ) return null;

  const x = (screen.x - viewport.left - transform.panX) / (transform.pageWidth * transform.zoom);
  const y = (screen.y - viewport.top - transform.panY) / (transform.pageHeight * transform.zoom);
  return {
    x: Math.max(0, Math.min(1, x)),
    y: Math.max(0, Math.min(1, y)),
  };
}

export function planToScreen(
  point: PlanPoint,
  viewport: PlotViewport,
  transform: PlotTransform,
): PlanPoint {
  return {
    x: viewport.left + transform.panX + point.x * transform.pageWidth * transform.zoom,
    y: viewport.top + transform.panY + point.y * transform.pageHeight * transform.zoom,
  };
}
