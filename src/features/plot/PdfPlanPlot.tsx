import { DeviceDot } from "./DeviceDot";
import {
  useCallback, useEffect, useMemo, useRef, useState,
  type PointerEvent as ReactPointerEvent, type WheelEvent,
} from "react";
import {
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PdfPlanPlotProps, PlacementV1 } from "./pdfPlanTypes";
import { usePdfRaster } from "./usePdfRaster";
import { usePlotSelection } from "./usePlotSelection";
import { markerProps, resizeMarkers } from "./useMarkerSizes";
import { clampZoom, maximumZoom, minimumZoom, screenToPlan } from "./planCoordinates";
import "./plot.css";
import { useFixtureMarkers, FixtureLight, FixtureDetails } from "./FixtureLight";

const maximumPdfBytes = 256 * 1024 * 1024;
const maximumPdfPages = 512;

type Size = { width: number; height: number };
type LoadState = "loading" | "ready" | "error";
type DragState = {
  pointerId: number;
  moved: boolean;
  clientX: number;
  clientY: number;
  x: number;
  y: number;
};

function isValidPlacement(placement: PlacementV1) {
  return placement.pageId.length > 0 &&
    Number.isFinite(placement.x) && placement.x >= 0 && placement.x <= 1 &&
    Number.isFinite(placement.y) && placement.y >= 0 && placement.y <= 1 &&
    Number.isFinite(placement.rotationDeg) &&
    placement.rotationDeg >= 0 && placement.rotationDeg < 360;
}

export function PdfPlanPlot({
  page,
  pages,
  placements,
  assets,
  labels = [],
  fixtures = [], frames = [], library, selectedId, onSelect, onSelectionChange,
  onPlacementsChanged,
  onPageChange,
  onPlaceTarget, readOnly = false, layoutLocked, onResizeMarkers,
}: PdfPlanPlotProps) {

  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const surface = useRef<HTMLDivElement>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageSize, setPageSize] = useState<Size | null>(null);
  const [viewportSize, setViewportSize] = useState<Size>({ width: 0, height: 0 });
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [placeKind, setPlaceKind] = useState<"fixture" | "device" | null>(null);
  const [localSelection, setLocalSelection] = useState<string | null>(null);
  const selectedTargetId = selectedId === undefined ? localSelection : selectedId;
  const markers = new Map(useFixtureMarkers(fixtures, frames, library).map(marker => [marker.fixture.id, marker]));
  const [errorMessage, setErrorMessage] = useState("");
  const readPdf = assets.readPdf;

  useEffect(() => {
    const element = viewportRef.current;
    if (!element) return;
    const observer = new ResizeObserver(entries => {
      const bounds = entries[0]?.contentRect;
      if (bounds) setViewportSize({ width: bounds.width, height: bounds.height });
    });
    observer.observe(element);
    return () => observer.disconnect();
  }, []);

  useEffect(() => {
    let active = true;
    const task = { current: null as PDFDocumentLoadingTask | null };
    setDocument(null);
    setPageSize(null);
    setLoadState("loading");
    setErrorMessage("");
    setZoom(1);
    setPan({ x: 0, y: 0 });

    async function loadPdf() {
      try {
        const bytes = await readPdf(page.assetId);
        if (!active) return;
        if (!(bytes instanceof Uint8Array) || bytes.byteLength === 0 || bytes.byteLength > maximumPdfBytes) {
          throw new Error("PDF asset exceeds the allowed size.");
        }
        const pdfjs = await import("pdfjs-dist");
        pdfjs.GlobalWorkerOptions.workerSrc = pdfWorkerUrl;
        task.current = pdfjs.getDocument({
          data: bytes,
          disableAutoFetch: true,
          disableStream: true,
          enableXfa: false,
          isEvalSupported: false,
          useSystemFonts: false,
        });
        const loaded = await task.current.promise;
        if (!active) {
          return;
        }
        if (loaded.numPages < 1 || loaded.numPages > maximumPdfPages ||
          !Number.isInteger(page.pageIndex) || page.pageIndex < 0 || page.pageIndex >= loaded.numPages) {
          throw new Error("The selected PDF page is unavailable.");
        }
        setDocument(loaded);
      } catch {
        if (!active) return;
        const failedTask = task.current;
        task.current = null;
        if (failedTask) void failedTask.destroy().catch(() => undefined);
        setLoadState("error");
        setErrorMessage("This plan could not be loaded. Check the PDF asset and selected page.");
      }
    }

    void loadPdf();
    return () => {
      active = false;
      if (task.current) void task.current.destroy().catch(() => undefined);
    };
  }, [readPdf, page.assetId, page.pageIndex]);

  const detail = usePdfRaster({
    document, pageIndex: page.pageIndex, viewportSize, zoom, pan,
    canvasRef, setPageSize, setLoadState, setErrorMessage,
  });

  const allPagePlacements = useMemo(
    () => placements.filter(item => item.pageId === page.id && isValidPlacement(item)),
    [page.id, placements],
  );
  const hiddenIds = new Set(fixtures.filter(fixture => fixture.hiddenFromPlot).map(fixture => fixture.id));
  const pagePlacements = allPagePlacements.filter(item => item.target.kind !== "fixture" || !hiddenIds.has(item.target.id));
  const labelsByTarget = useMemo(
    () => new Map(labels.map(item => [`${item.target.kind}:${item.target.id}`, item])),
    [labels],
  );
  const pageOrder = pages?.slice() ?? [];
  const currentPageOrder = pageOrder.findIndex(item => item.id === page.id);

  const changeZoom = useCallback((next: number) => {
    setZoom(clampZoom(next));
  }, []);

  const selection = usePlotSelection({
    surface, active: selectedTargetId, step: 0.002, readOnly, layoutLocked, zoom, onSelectionChange,
    items: pagePlacements.map(item => ({ id: item.target.id, x: item.x, y: item.y })),
    select(id) { setLocalSelection(id); onSelect?.(id); },
    commit(points) {
      if (readOnly || layoutLocked) return;
      const moved = new Map(points.map(point => [point.id, point]));
      onPlacementsChanged(allPagePlacements.map(item => {
        const point = moved.get(item.target.id);
        return point ? { ...item, x: point.x, y: point.y } : item;
      }));
    },
  });

  function handleWheel(event: WheelEvent<HTMLDivElement>) {
    if (!pageSize) return;
    event.preventDefault();
    const delta = event.deltaY < 0 ? 1.12 : 1 / 1.12;
    const nextZoom = clampZoom(zoom * delta);
    const rect = event.currentTarget.getBoundingClientRect();
    const localX = event.clientX - rect.left;
    const localY = event.clientY - rect.top;
    const ratio = nextZoom / zoom;
    setPan({ x: localX - (localX - pan.x) * ratio, y: localY - (localY - pan.y) * ratio });
    setZoom(nextZoom);
  }

  function beginPan(event: ReactPointerEvent<HTMLDivElement>) {
    if (event.button !== 0 || !event.isPrimary || (placeKind && !layoutLocked)) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId, moved: false, clientX: event.clientX, clientY: event.clientY,
      x: pan.x, y: pan.y,
    };
  }

  function updatePan(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId) return;
    drag.moved ||= Math.hypot(event.clientX - drag.clientX, event.clientY - drag.clientY) >= 3;
    if (drag.moved) setPan({ x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
  }

  function placeAtPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (layoutLocked || !placeKind || !pageSize || !onPlaceTarget) return;
    const rect = event.currentTarget.getBoundingClientRect();
    const point = screenToPlan(
      { x: event.clientX, y: event.clientY },
      { left: rect.left, top: rect.top, width: rect.width, height: rect.height },
      { pageWidth: pageSize.width, pageHeight: pageSize.height, zoom, panX: pan.x, panY: pan.y },
    );
    if (point) {
      onPlaceTarget(placeKind, point, page.id);
      setPlaceKind(null);
    }
  }

  const selected = selectedTargetId && pagePlacements.some(item =>
    item.target.kind === "fixture" && item.target.id === selectedTargetId) && markers.get(selectedTargetId);
  return (
    <section className="fixture-plot pdf-plan-plot" aria-label="Venue plan">
      <div className="pdf-plan-heading">
        <div>
          <h2>Venue plan <span>{pagePlacements.length}</span></h2>
          <p>Click blank space to deselect · Left-drag to pan · Right-drag to select · Right-click to arrange</p>
        </div>
        <div className="pdf-plan-controls" aria-label="Plan controls">
          {pages && onPageChange && pageOrder.length > 1 && (
            <div className="pdf-page-navigation" aria-label="PDF pages">
              <button type="button" aria-label="Previous PDF page" disabled={currentPageOrder <= 0}
                onClick={() => onPageChange(pageOrder[currentPageOrder - 1]!)}>‹</button>
              <span>Page {currentPageOrder + 1} of {pageOrder.length}</span>
              <button type="button" aria-label="Next PDF page"
                disabled={currentPageOrder < 0 || currentPageOrder >= pageOrder.length - 1}
                onClick={() => onPageChange(pageOrder[currentPageOrder + 1]!)}>›</button>
            </div>
          )}
          <button type="button" aria-label="Zoom out" disabled={zoom <= minimumZoom}
            onClick={() => changeZoom(zoom / 1.2)}>−</button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= maximumZoom}
            onClick={() => changeZoom(zoom * 1.2)}>+</button>
          <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Fit</button>
        </div>
      </div>

      {!readOnly && !layoutLocked && onPlaceTarget && (
        <div className="pdf-place-controls" role="group" aria-label="Place a project item">
          <button type="button" aria-pressed={placeKind === "fixture"}
            onClick={() => setPlaceKind(placeKind === "fixture" ? null : "fixture")}>Place fixture</button>
          <button type="button" aria-pressed={placeKind === "device"}
            onClick={() => setPlaceKind(placeKind === "device" ? null : "device")}>Place node</button>
          {placeKind && <span>Click the plan to place a {placeKind}.</span>}
        </div>
      )}
      <div
        className={`plot-field pdf-plan-field${placeKind && !layoutLocked ? " is-placing" : ""}`}
        ref={viewportRef}
        {...selection.field}
        onWheel={handleWheel}
        onPointerDown={event => {
          if (event.button === 2) selection.field.onPointerDown?.(event);
          else if (event.button === 0 && placeKind && !layoutLocked) placeAtPointer(event);
          else beginPan(event);
        }}
        onPointerMove={event => {
          if (dragRef.current) updatePan(event);
          else selection.field.onPointerMove?.(event);
        }}
        onPointerUp={event => {
          const start = dragRef.current;
          if (start?.pointerId === event.pointerId) {
            dragRef.current = null;
            if (!start.moved && Math.hypot(start.clientX - event.clientX, start.clientY - event.clientY) < 3) selection.clear();
          } else selection.field.onPointerUp?.(event);
        }}
        onPointerCancel={event => {
          dragRef.current = null;
          selection.field.onPointerCancel?.(event);
        }}
        onLostPointerCapture={event => {
          dragRef.current = null;
          selection.field.onLostPointerCapture?.(event);
        }}
        onDoubleClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
        aria-label={`Venue plan page ${page.pageIndex + 1}`}
      >
        {selection.controls}
        {loadState === "loading" && <p className="pdf-plan-state" role="status">Loading plan page…</p>}
        {loadState === "error" && <p className="pdf-plan-state" role="alert">{errorMessage}</p>}
          <div ref={surface} hidden={!pageSize}
            className="pdf-plan-surface"
            style={{
              width: pageSize?.width,
              height: pageSize?.height,
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
          >
            <canvas ref={canvasRef} className="pdf-plan-canvas" aria-label="PDF venue plan page" />
            {detail}
            {selection.box}
            {selection.bounding}
            <div className="pdf-placement-layer" aria-label="Project placements">
              {pageSize && pagePlacements.map(placement => {
                const key = `${placement.target.kind}:${placement.target.id}`;
                const label = labelsByTarget.get(key);
                const position = selection.position(placement.target.id, placement.x, placement.y);
                const marker = placement.target.kind === "fixture" && markers.get(placement.target.id);
                const appearance = markerProps(placement.target.kind, marker ? marker.fixture.markerSize : label?.markerSize);
                return (
                  <button
                    type="button"
                    key={key}
                    className={`plot-marker pdf-placement ${placement.target.kind}`}
                    data-compact={appearance["data-compact"]}
                    onWheel={event => {
                      if (readOnly || layoutLocked || !onResizeMarkers || !selection.selectedIds.includes(placement.target.id)) return;
                      event.stopPropagation();
                      event.preventDefault();
                      const changes = resizeMarkers(pagePlacements.map(item => ({
                        id: item.target.id, kind: item.target.kind,
                        size: item.target.kind === "fixture" ? markers.get(item.target.id)?.fixture.markerSize :
                          labelsByTarget.get(`device:${item.target.id}`)?.markerSize,
                      })), selection.selectedIds, event.deltaY);
                      if (Object.keys(changes).length) onResizeMarkers(changes);
                    }}
                    style={{
                      ...appearance.style,
                      left: `${position.x * 100}%`,
                      top: `${position.y * 100}%`,
                      transform: `translate(-50%, -50%) scale(${1 / zoom}) rotate(${placement.rotationDeg}deg)`,
                    }}
                    aria-label={marker ? marker.label : `${label?.label ?? `${placement.target.kind} ${placement.target.id}`}${label?.detail ? `, ${label.detail}` : ""}`}
                    {...selection.marker(placement.target.id, readOnly)}
                  >
                    {placement.target.kind === "device" ? <DeviceDot name={label?.label ?? "Node"} detail={label?.detail} /> : marker ? <FixtureLight marker={marker} /> : <>
                      <span className="plot-lamp" />
                      <span className="plot-caption">
                        <span>{label?.label ?? placement.target.kind}</span>
                      </span>
                    </>}
                  </button>
                );
              })}
            </div>
          </div>
      </div>
      {selected && <FixtureDetails marker={selected} />}
    </section>
  );
}
