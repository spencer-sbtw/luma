import {
  useCallback, useEffect, useMemo, useRef, useState,
  type PointerEvent as ReactPointerEvent, type WheelEvent,
} from "react";
import {
  type PDFDocumentProxy,
  type PDFDocumentLoadingTask,
  type PDFPageProxy,
  type RenderTask,
} from "pdfjs-dist";
import pdfWorkerUrl from "pdfjs-dist/build/pdf.worker.min.mjs?url";
import type { PdfPlanPlotProps, PlacementV1 } from "./pdfPlanTypes";
import { pageRaster } from "./pdfRaster";
import { clampZoom, screenToPlan } from "./planCoordinates";
import "./plot.css";
import { fixtureMarkers, FixtureLight, FixtureDetails } from "./FixtureLight";

const maximumPdfBytes = 256 * 1024 * 1024;
const maximumPdfPages = 512;

type Size = { width: number; height: number };
type LoadState = "loading" | "ready" | "error";
type DragState = {
  pointerId: number;
  targetId: string;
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

function cancelSafely(task: RenderTask | null) {
  if (!task) return;
  try { task.cancel(); } catch { /* a completed render is already released */ }
}

export function PdfPlanPlot({
  page,
  pages,
  placements,
  assets,
  labels = [],
  fixtures = [], frames = [], library, selectedId, onSelect,
  onPlacementsChanged,
  onPageChange,
  onPlaceTarget,
}: PdfPlanPlotProps) {
  const viewportRef = useRef<HTMLDivElement>(null);
  const canvasRef = useRef<HTMLCanvasElement>(null);
  const dragRef = useRef<DragState | null>(null);
  const renderTaskRef = useRef<RenderTask | null>(null);
  const [document, setDocument] = useState<PDFDocumentProxy | null>(null);
  const [pageSize, setPageSize] = useState<Size | null>(null);
  const [viewportSize, setViewportSize] = useState<Size>({ width: 0, height: 0 });
  const [loadState, setLoadState] = useState<LoadState>("loading");
  const [zoom, setZoom] = useState(1);
  const [pan, setPan] = useState({ x: 0, y: 0 });
  const [placeKind, setPlaceKind] = useState<"fixture" | "device" | null>(null);
  const [localSelection, setLocalSelection] = useState<string | null>(null);
  const selectedTargetId = selectedId === undefined ? localSelection : selectedId ?? localSelection;
  const markers = new Map(fixtureMarkers(fixtures, frames, library).map(marker => [marker.fixture.id, marker]));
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

  useEffect(() => {
    if (!document) return;
    const pdfDocument: PDFDocumentProxy = document;
    if (viewportSize.width <= 0 || viewportSize.height <= 0) return;
    let active = true;
    let renderTask: RenderTask | null = null;
    let canvas: HTMLCanvasElement | null = null;
    let pdfPage: PDFPageProxy | null = null;
    renderTaskRef.current = null;
    setLoadState("loading");
    setPageSize(null);

    async function renderPage() {
      try {
        pdfPage = await pdfDocument.getPage(page.pageIndex + 1);
        if (!active) {
          return;
        }
        const initialViewport = pdfPage.getViewport({ scale: 1 });
        if (!Number.isFinite(initialViewport.width) || !Number.isFinite(initialViewport.height) ||
          initialViewport.width <= 0 || initialViewport.height <= 0) {
          throw new Error("Invalid PDF page dimensions.");
        }
        const raster = pageRaster(
          initialViewport.width,
          initialViewport.height,
          viewportSize.width,
          viewportSize.height,
          window.devicePixelRatio || 1,
        );
        if (!raster) throw new Error("Invalid PDF render scale.");
        const fitScale = raster.cssWidth / initialViewport.width;
        const cssViewport = pdfPage.getViewport({ scale: fitScale });
        const deviceScale = raster.scale;
        setPageSize({ width: cssViewport.width, height: cssViewport.height });
        await new Promise<void>(resolve => requestAnimationFrame(() => resolve()));
        if (!active) {
          return;
        }
        canvas = canvasRef.current;
        if (!canvas) throw new Error("Canvas is unavailable.");
        canvas.width = Math.max(1, Math.floor(cssViewport.width * deviceScale));
        canvas.height = Math.max(1, Math.floor(cssViewport.height * deviceScale));
        canvas.style.width = `${cssViewport.width}px`;
        canvas.style.height = `${cssViewport.height}px`;
        const context = canvas.getContext("2d", { alpha: false });
        if (!context) throw new Error("Canvas is unavailable.");
        context.fillStyle = "#fff";
        context.fillRect(0, 0, canvas.width, canvas.height);
        renderTask = pdfPage.render({
          canvas: null,
          canvasContext: context,
          viewport: cssViewport,
          transform: deviceScale === 1 ? undefined : [deviceScale, 0, 0, deviceScale, 0, 0],
        });
        renderTaskRef.current = renderTask;
        await renderTask.promise;
        if (!active) return;
        setPageSize({ width: cssViewport.width, height: cssViewport.height });
        setLoadState("ready");
      } catch {
        if (!active) return;
        setLoadState("error");
        setErrorMessage("This PDF page could not be rendered.");
      } finally {
        pdfPage?.cleanup();
      }
    }

    void renderPage();
    return () => {
      active = false;
      cancelSafely(renderTask);
      if (renderTaskRef.current === renderTask) renderTaskRef.current = null;
      if (canvas) {
        const context = canvas.getContext("2d");
        context?.clearRect(0, 0, canvas.width, canvas.height);
      }
    };
  }, [document, page.pageIndex, viewportSize.height, viewportSize.width]);

  const pagePlacements = useMemo(
    () => placements.filter(item => item.pageId === page.id && isValidPlacement(item)),
    [page.id, placements],
  );
  const labelsByTarget = useMemo(
    () => new Map(labels.map(item => [`${item.target.kind}:${item.target.id}`, item])),
    [labels],
  );
  const pageOrder = pages?.slice() ?? [];
  const currentPageOrder = pageOrder.findIndex(item => item.id === page.id);

  const changeZoom = useCallback((next: number) => {
    setZoom(clampZoom(next));
  }, []);

  function movePlacement(targetId: string, x: number, y: number) {
    onPlacementsChanged(pagePlacements.map(item => item.target.id === targetId
      ? { ...item, x: Math.max(0, Math.min(1, x)), y: Math.max(0, Math.min(1, y)) }
      : item));
  }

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
    if (event.button !== 0 || !event.isPrimary || placeKind) return;
    event.currentTarget.setPointerCapture(event.pointerId);
    dragRef.current = {
      pointerId: event.pointerId, targetId: "", clientX: event.clientX, clientY: event.clientY,
      x: pan.x, y: pan.y,
    };
  }

  function updatePan(event: ReactPointerEvent<HTMLDivElement>) {
    const drag = dragRef.current;
    if (!drag || drag.pointerId !== event.pointerId || drag.targetId) return;
    setPan({ x: drag.x + event.clientX - drag.clientX, y: drag.y + event.clientY - drag.clientY });
  }

  function placeAtPointer(event: ReactPointerEvent<HTMLDivElement>) {
    if (!placeKind || !pageSize || !onPlaceTarget) return;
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
          <p>Drag markers to place them. Scroll to zoom; drag the plan to pan.</p>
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
          <button type="button" aria-label="Zoom out" disabled={zoom <= 0.5}
            onClick={() => changeZoom(zoom / 1.2)}>−</button>
          <span aria-live="polite">{Math.round(zoom * 100)}%</span>
          <button type="button" aria-label="Zoom in" disabled={zoom >= 4}
            onClick={() => changeZoom(zoom * 1.2)}>+</button>
          <button type="button" onClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}>Fit</button>
        </div>
      </div>
      {onPlaceTarget && (
        <div className="pdf-place-controls" role="group" aria-label="Place a project item">
          <button type="button" aria-pressed={placeKind === "fixture"}
            onClick={() => setPlaceKind(placeKind === "fixture" ? null : "fixture")}>Place fixture</button>
          <button type="button" aria-pressed={placeKind === "device"}
            onClick={() => setPlaceKind(placeKind === "device" ? null : "device")}>Place node</button>
          {placeKind && <span>Click the plan to place a {placeKind}.</span>}
        </div>
      )}
      <div
        className={`plot-field pdf-plan-field${placeKind ? " is-placing" : ""}`}
        ref={viewportRef}
        onWheel={handleWheel}
        onPointerDown={event => {
          const targetIsMarker = event.target instanceof Element && Boolean(event.target.closest("button"));
          if (placeKind && !targetIsMarker) placeAtPointer(event);
          else if (!targetIsMarker) beginPan(event);
        }}
        onPointerMove={updatePan}
        onPointerUp={() => { dragRef.current = null; }}
        onPointerCancel={() => { dragRef.current = null; }}
        onLostPointerCapture={() => { dragRef.current = null; }}
        onDoubleClick={() => { setZoom(1); setPan({ x: 0, y: 0 }); }}
        aria-label={`Venue plan page ${page.pageIndex + 1}`}
      >
        {loadState === "loading" && <p className="pdf-plan-state" role="status">Loading plan page…</p>}
        {loadState === "error" && <p className="pdf-plan-state" role="alert">{errorMessage}</p>}
        {pageSize && (
          <div
            className="pdf-plan-surface"
            style={{
              width: pageSize.width,
              height: pageSize.height,
              transform: `translate3d(${pan.x}px, ${pan.y}px, 0) scale(${zoom})`,
            }}
          >
            <canvas ref={canvasRef} className="pdf-plan-canvas" aria-label="PDF venue plan page" />
            <div className="pdf-placement-layer" aria-label="Project placements">
              {pagePlacements.map(placement => {
                const key = `${placement.target.kind}:${placement.target.id}`;
                const label = labelsByTarget.get(key);
                const marker = placement.target.kind === "fixture" && markers.get(placement.target.id);
                function select() {
                  setLocalSelection(marker && selectedId !== undefined ? null : placement.target.id);
                  onSelect?.(marker ? placement.target.id : null);
                }
                return (
                  <button
                    type="button"
                    key={key}
                    className={`plot-marker pdf-placement ${placement.target.kind}`}
                    style={{
                      left: `${placement.x * 100}%`,
                      top: `${placement.y * 100}%`,
                      rotate: `${placement.rotationDeg}deg`,
                    }}
                    aria-label={marker ? marker.label : `${label?.label ?? `${placement.target.kind} ${placement.target.id}`}${label?.detail ? `, ${label.detail}` : ""}`}
                    aria-pressed={selectedTargetId === placement.target.id}
                    onClick={select}
                    onKeyDown={event => {
                      const step = event.shiftKey ? 0.01 : 0.002;
                      const delta = {
                        ArrowUp: [0, -step], ArrowDown: [0, step],
                        ArrowLeft: [-step, 0], ArrowRight: [step, 0],
                      }[event.key];
                      if (!delta) return;
                      select();
                      event.preventDefault();
                      movePlacement(placement.target.id, placement.x + delta[0]!, placement.y + delta[1]!);
                    }}
                    onPointerDown={event => {
                      if (event.button !== 0 || !event.isPrimary) return;
                      event.stopPropagation();
                      event.currentTarget.setPointerCapture(event.pointerId);
                      dragRef.current = {
                        pointerId: event.pointerId, targetId: placement.target.id,
                        clientX: event.clientX, clientY: event.clientY,
                        x: placement.x, y: placement.y,
                      };
                      select();
                    }}
                    onPointerMove={event => {
                      const drag = dragRef.current;
                      if (!drag || drag.pointerId !== event.pointerId || drag.targetId !== placement.target.id) return;
                      movePlacement(
                        placement.target.id,
                        drag.x + (event.clientX - drag.clientX) / (pageSize.width * zoom),
                        drag.y + (event.clientY - drag.clientY) / (pageSize.height * zoom),
                      );
                    }}
                    onPointerUp={() => { dragRef.current = null; }}
                    onLostPointerCapture={() => { dragRef.current = null; }}
                  >
                    {marker ? <FixtureLight marker={marker} /> : <>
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
        )}
      </div>
      {selected && <FixtureDetails marker={selected} />}
    </section>
  );
}
