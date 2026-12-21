// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, waitFor } from "@testing-library/react";
import { useEffect } from "react";
import { afterEach, expect, it, vi } from "vitest";
import { Browser, MonitorPlot } from "./Browser";
import type { PdfPlanPlotProps } from "../features/plot/pdfPlanTypes";

vi.mock("../features/plot/PdfPlanPlot", () => ({
  PdfPlanPlot: function MockPdf({ page, assets, placements, fixtures, labels, readOnly }: PdfPlanPlotProps) {
    useEffect(() => { void assets.readPdf(page.assetId); }, [assets, page.assetId]);
    return <div aria-label={readOnly ? "Read-only PDF" : "Editing PDF"}>
      {placements.map(item => {
        const id = item.target.id;
        return <p key={id}>{fixtures?.find(f => f.id === id)?.name ?? labels?.find(l => l.target.id === id)?.label}</p>;
      })}
    </div>;
  },
}));

const fixtureId = "00000000-0000-4000-8000-000000000001";
const nodeId = "00000000-0000-4000-8000-000000000002";
const pageId = "00000000-0000-4000-8000-000000000003";
const assetId = "00000000-0000-4000-8000-000000000004";
const fixtures = [{ id: fixtureId, name: "Test light", x: 20, y: 40, universe: 1, address: 1, channels: {}, footprint: null }];
const devices = [{ id: nodeId, name: "Test node", x: 70, y: 80, detail: null }];

afterEach(() => { cleanup(); vi.unstubAllGlobals(); });

it("mirrors an active PDF with fixture and node placements and reuses it between level polls", async () => {
  const layout = {
    markers: fixtures, devices, page: { id: pageId, assetId, pageIndex: 0 },
    placements: (["fixture", "device"] as const).map(kind => ({
      target: { kind, id: kind === "fixture" ? fixtureId : nodeId }, pageId, x: .2, y: .4, rotationDeg: 0,
    })),
  };
  const fetch = vi.fn(async (path: string) => {
    if (path === "/api/v1/levels") return Response.json({ revision: 1, frames: [] });
    if (path === "/api/v1/venue") return Response.json({ revision: 1, layout });
    return new Response("%PDF-1.7", { headers: { "Content-Type": "application/pdf" } });
  });
  vi.stubGlobal("fetch", fetch);
  render(<MonitorPlot token="local-test" />);
  expect(await screen.findByLabelText("Read-only PDF")).toBeTruthy();
  expect(screen.getByText("Test light")).toBeTruthy();
  expect(screen.getByText("Test node")).toBeTruthy();
  await waitFor(() => expect(fetch.mock.calls.filter(([p]) => p === "/api/v1/levels").length).toBeGreaterThan(1));
  expect(fetch.mock.calls.filter(([p]) => p === "/api/v1/venue")).toHaveLength(1);
  expect(fetch.mock.calls.filter(([p]) => p === "/api/v1/plan/" + assetId)).toHaveLength(1);
  expect(fetch).toHaveBeenCalledWith("/api/v1/plan/" + assetId, expect.objectContaining({
    headers: { Authorization: "Bearer local-test" }, redirect: "error",
  }));
});

it("does not display or call scene controls when a browser signs in", async () => {
  const fetch = vi.fn(async (path: string) => {
    if (path === "/api/v1/levels") return Response.json({ revision: 1, frames: [] });
    return Response.json({ revision: 1, layout: { markers: fixtures, devices, page: null, placements: [] } });
  });
  vi.stubGlobal("fetch", fetch);
  render(<Browser />);
  fireEvent.change(screen.getByLabelText("Session token"), { target: { value: "test-token" } });
  fireEvent.click(screen.getByRole("button", { name: "Connect" }));
  expect(await screen.findByRole("button", { name: /Test light/ })).toBeTruthy();
  expect(screen.queryByRole("button", { name: /record|play live|arm output/i })).toBeNull();
  expect(fetch.mock.calls.map(([path]) => path)).not.toContain("/api/v1/scenes");
  fireEvent.click(screen.getByRole("button", { name: "Disconnect" }));
  expect(screen.queryByRole("button", { name: /Test light/ })).toBeNull();
});

it("keeps named fixtures with unknown modes and nodes visible on the fallback grid", async () => {
  vi.stubGlobal("fetch", vi.fn(async (path: string) => path === "/api/v1/levels"
    ? Response.json({ revision: 1, frames: [] })
    : Response.json({ revision: 1, layout: { markers: fixtures, devices, page: null, placements: [] } })));
  render(<MonitorPlot token="local-test" />);
  expect(await screen.findByRole("button", { name: /Test light/ })).toBeTruthy();
  expect(screen.getByRole("button", { name: /Test node/ })).toBeTruthy();
});
