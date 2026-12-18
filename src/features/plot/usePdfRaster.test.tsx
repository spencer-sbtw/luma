// @vitest-environment jsdom
import { act, cleanup, render } from "@testing-library/react";
import type { PDFDocumentProxy } from "pdfjs-dist";
import { afterEach, expect, it, vi } from "vitest";
import { usePdfRaster } from "./usePdfRaster";

afterEach(() => {
  cleanup();
  vi.restoreAllMocks();
  vi.useRealTimers();
});

function Host(props: Parameters<typeof usePdfRaster>[0]) {
  return usePdfRaster(props);
}

it("debounces detailed crops, keeps fit pixels and rejects late completions after panning", async () => {
  vi.useFakeTimers();
  vi.spyOn(HTMLCanvasElement.prototype, "getContext").mockReturnValue({} as CanvasRenderingContext2D);
  let complete = () => {};
  const pending = new Promise<void>(resolve => { complete = resolve; });
  const cancel = vi.fn();
  const paint = vi.fn()
    .mockReturnValueOnce({ promise: Promise.resolve(), cancel: vi.fn() })
    .mockReturnValueOnce({ promise: pending, cancel })
    .mockReturnValueOnce({ promise: Promise.resolve(), cancel: vi.fn() });
  const page = {
    getViewport: ({ scale }: { scale: number }) => ({ width: 600 * scale, height: 400 * scale }),
    render: paint, cleanup: vi.fn(),
  };
  const props = {
    document: { getPage: async () => page } as unknown as PDFDocumentProxy,
    pageIndex: 0, viewportSize: { width: 632, height: 432 }, pan: { x: 0, y: 0 },
    canvasRef: { current: document.createElement("canvas") }, zoom: 4,
    setLoadState: vi.fn(), setPageSize: vi.fn(), setErrorMessage: vi.fn(),
  };
  const view = render(<Host {...props} />);
  await act(() => vi.advanceTimersByTimeAsync(0));
  expect(paint).toHaveBeenCalledTimes(1);
  await act(() => vi.advanceTimersByTimeAsync(150));
  expect(paint).toHaveBeenCalledTimes(2);
  view.rerender(<Host {...props} pan={{ x: -400, y: 0 }} />);
  expect(cancel).toHaveBeenCalledOnce();
  await act(() => vi.advanceTimersByTimeAsync(150));
  const tile = view.container.querySelector("canvas");
  expect(tile?.style.left).toBe("100px");
  await act(async () => { complete(); await pending; });
  expect(view.container.querySelector("canvas")).toBe(tile);
  expect(props.setLoadState.mock.calls).toEqual([["loading"], ["ready"]]);
});
