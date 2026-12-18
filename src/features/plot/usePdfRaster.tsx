import { useEffect, useRef, useState, type RefObject } from "react";
import type { PDFDocumentProxy, PDFPageProxy, RenderTask } from "pdfjs-dist";
import { pageRaster, viewportRaster } from "./pdfRaster";

type Size = { width: number; height: number };
type Options = {
  document: PDFDocumentProxy | null;
  pageIndex: number;
  viewportSize: Size;
  zoom: number;
  pan: { x: number; y: number };
  canvasRef: RefObject<HTMLCanvasElement | null>;
  setPageSize: (size: Size | null) => void;
  setLoadState: (state: "loading" | "ready" | "error") => void;
  setErrorMessage: (message: string) => void;
};
type Base = { page: PDFPageProxy; viewport: ReturnType<PDFPageProxy["getViewport"]>; scale: number };

function paint(page: PDFPageProxy, viewport: Base["viewport"], canvas: HTMLCanvasElement,
  raster: { pixelWidth: number; pixelHeight: number; cssWidth: number; cssHeight: number },
  transform: number[]) {
  canvas.width = raster.pixelWidth;
  canvas.height = raster.pixelHeight;
  canvas.style.width = raster.cssWidth + "px";
  canvas.style.height = raster.cssHeight + "px";
  const context = canvas.getContext("2d", { alpha: false });
  if (!context) throw new Error("Canvas unavailable.");
  return page.render({ canvas: null, canvasContext: context, viewport, transform });
}

export function usePdfRaster({
  document: pdf, pageIndex, viewportSize: { width, height }, zoom, pan: { x, y },
  canvasRef, setPageSize, setLoadState, setErrorMessage,
}: Options) {
  const overlay = useRef<HTMLDivElement>(null);
  const [base, setBase] = useState<Base | null>(null);
  const dpr = window.devicePixelRatio || 1;

  useEffect(() => {
    setBase(null);
    if (!pdf || width <= 0 || height <= 0) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    let page: PDFPageProxy | undefined;
    setLoadState("loading");
    setPageSize(null);

    async function fit(source: PDFDocumentProxy) {
      try {
        page = await source.getPage(pageIndex + 1);
        if (cancelled) return;
        const initial = page.getViewport({ scale: 1 });
        const raster = pageRaster(initial.width, initial.height, width, height, dpr);
        if (!raster || !canvasRef.current) throw new Error("Invalid PDF raster.");
        const viewport = page.getViewport({ scale: raster.cssWidth / initial.width });
        const { scale } = raster;
        task = paint(page, viewport, canvasRef.current, raster, [scale, 0, 0, scale, 0, 0]);
        await task.promise;
        if (cancelled) return;
        setBase({ page, viewport, scale });
        setPageSize({ width: viewport.width, height: viewport.height });
        setLoadState("ready");
      } catch {
        if (cancelled) return;
        setLoadState("error");
        setErrorMessage("This PDF page could not be rendered.");
      }
    }

    void fit(pdf);
    return () => {
      cancelled = true;
      task?.cancel();
      page?.cleanup();
    };
  }, [pdf, pageIndex, width, height, canvasRef, dpr, setPageSize, setLoadState, setErrorMessage]);

  useEffect(() => {
    const layer = overlay.current;
    if (!layer) return;
    if (!base || zoom * dpr <= base.scale) {
      layer.replaceChildren();
      return;
    }
    const { page, viewport } = base;
    const crop = viewportRaster(viewport, { width, height }, zoom, { x, y }, dpr);
    if (!crop) return;
    let cancelled = false;
    let task: RenderTask | undefined;
    const timer = window.setTimeout(async () => {
      const tile = document.createElement("canvas");
      tile.style.position = "absolute";
      tile.style.left = crop.left + "px";
      tile.style.top = crop.top + "px";
      tile.style.maxWidth = "none";
      try {
        task = paint(page, viewport, tile, crop, crop.transform);
        await task.promise;
        // Publish only finished pixels. The fitted canvas covers newly exposed areas during pan.
        if (!cancelled) layer.replaceChildren(tile);
      } catch {
        // A cancelled or failed detail pass leaves the fitted page usable.
        tile.width = 0;
      }
    }, 140);
    return () => {
      cancelled = true;
      window.clearTimeout(timer);
      task?.cancel();
    };
  }, [base, width, height, x, y, zoom, dpr]);

  return <div ref={overlay} aria-hidden="true" style={{ position: "absolute", inset: 0, pointerEvents: "none" }} />;
}
