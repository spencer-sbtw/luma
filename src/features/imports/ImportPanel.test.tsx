// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import type { Node } from "../../domain/dmxlan";
import { ImportPanel } from "./ImportPanel";

afterEach(cleanup);

const port = {
  number: 1, direction: "Output", mode: "Single", protocol: "sACN", universe: "55", rdm: "0",
};
const first: Node = {
  name: "Stage", ip: "192.0.2.1", model: "Test", label: "Rack A",
  position: { x: 500, y: 600 }, issues: ["Unknown option"],
  ports: [port, { ...port, number: 2, protocol: "Art-Net", universe: "0A" }],
};
const second: Node = { ...first, name: "Balcony", ip: "192.0.2.2" };
const pick = () => fireEvent.click(screen.getByText("Choose dmXLAN file"));
const inventory = () => screen.queryByRole("list", { name: "Imported nodes" });

it("keeps raw plan and node metadata visible before and after review", async () => {
  const details = {
    ...first, issues: [], ports: [], planColor: "00017", lock: "0", nodeGeneration: "003", backlight: "Off",
  };
  render(<ImportPanel choose={async () => ({ nodes: [details], warnings: [] })} />);
  pick();
  const select = await screen.findByRole("checkbox");
  const metadata = /Source values.*Plan colour 00017.*Lock 0.*Node generation 003.*Backlight Off/;
  expect(screen.getByText(metadata)).toBeTruthy();
  expect(screen.queryByText(/unsupported/i, { selector: ".warning" })).toBeNull();
  fireEvent.click(select);
  fireEvent.click(screen.getByText("Add selected (1)"));
  expect(within(inventory()!).getByText(metadata)).toBeTruthy();
});

it("shows a preview, preserves unsupported details and leaves the session unchanged on cancel", async () => {
  render(<ImportPanel choose={async () => ({ nodes: [first], warnings: ["File warning"] })} />);
  pick();
  await screen.findByText("Import preview");
  expect(screen.getByText("File warning")).toBeTruthy();
  expect(screen.getByText(/Label Rack A.*Source position \(500, 600\)/)).toBeTruthy();
  expect(screen.getByText(/Unsupported.*Unknown option/)).toBeTruthy();
  fireEvent.click(screen.getByText(/1 supported.*1 unsupported/));
  await screen.findByText(/Supported.*Port 1.*sACN 55/);
  expect(screen.getByText(/Unsupported.*Port 2.*Art-Net 0A.*unverified/)).toBeTruthy();
  expect((screen.getByText("Add selected (0)") as HTMLButtonElement).disabled).toBe(true);
  fireEvent.click(screen.getByRole("checkbox"));
  expect(inventory()).toBeNull();
  fireEvent.click(screen.getByText("Cancel preview"));
  expect(inventory()).toBeNull();
  expect(screen.queryByText("Import preview")).toBeNull();
});

it("adds only checked nodes, blocks repeat imports and undoes only the last batch", async () => {
  render(<ImportPanel choose={async () => ({ nodes: [first, second], warnings: [] })} />);
  pick();
  fireEvent.click(await screen.findByRole("checkbox", { name: /Stage/ }));
  fireEvent.click(screen.getByText("Add selected (1)"));
  expect(within(inventory()!).getByText("Stage")).toBeTruthy();
  expect(within(inventory()!).queryByText("Balcony")).toBeNull();
  pick();
  const duplicate = await screen.findByRole("checkbox", { name: /Stage/ });
  expect((duplicate as HTMLInputElement).disabled).toBe(true);
  expect(screen.getByText(/Conflict.*already in the offline inventory/)).toBeTruthy();
  fireEvent.click(screen.getByRole("checkbox", { name: /Balcony/ }));
  fireEvent.click(screen.getByText("Add selected (1)"));
  expect(within(inventory()!).getAllByRole("listitem")).toHaveLength(2);
  fireEvent.click(screen.getByText("Undo last import"));
  expect(within(inventory()!).getByText("Stage")).toBeTruthy();
  expect(within(inventory()!).queryByText("Balcony")).toBeNull();
  expect(screen.queryByText("Undo last import")).toBeNull();
});

it("handles cancelled, failed and empty file selections without leaking error details", async () => {
  const choose = vi.fn().mockResolvedValueOnce(null).mockRejectedValueOnce(new Error("private path"))
    .mockResolvedValueOnce({ nodes: [], warnings: [] });
  render(<ImportPanel choose={choose} />);
  pick();
  await screen.findByText("File selection cancelled.");
  pick();
  const alert = await screen.findByRole("alert");
  expect(alert.textContent).toContain("2 MiB");
  expect(alert.textContent).not.toContain("private path");
  pick();
  await screen.findByText("No nodes found in this file.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(inventory()).toBeNull();
});

it("selects only eligible rows and can clear the selection", async () => {
  const nodes = [first, second, { ...first, ip: "", name: "Unknown" }];
  render(<ImportPanel choose={async () => ({ nodes, warnings: [] })} />);
  pick();
  fireEvent.click(await screen.findByText("Select all eligible"));
  expect(screen.getByText("Add selected (2)")).toBeTruthy();
  expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
  const invalid = screen.getByRole("checkbox", { name: /Unknown/ }) as HTMLInputElement;
  expect(invalid.checked).toBe(false);
  expect(invalid.disabled).toBe(true);
  fireEvent.click(screen.getByText("Clear selection"));
  expect(screen.queryByRole("checkbox", { checked: true })).toBeNull();
  expect(inventory()).toBeNull();
});

it("publishes only reviewed additions, focuses the new inventory and publishes undo", async () => {
  const change = vi.fn();
  const choose = async () => ({ nodes: [first, second], warnings: [] });
  render(<ImportPanel choose={choose} onInventoryChange={change} />);
  pick();
  fireEvent.click(await screen.findByText("Select all eligible"));
  expect(change).not.toHaveBeenCalled();
  fireEvent.click(screen.getByText("Add selected (2)"));
  expect(change).toHaveBeenCalledWith([
    expect.objectContaining({ name: "Stage", bindings: [{ port: 1, protocol: "sACN", universe: 55 }] }),
    expect.objectContaining({ name: "Balcony" }),
  ]);
  expect(inventory()?.contains(document.activeElement)).toBe(true);
  expect(screen.getByRole("status").textContent).toContain("Added 2");
  fireEvent.click(screen.getByText("Undo last import"));
  expect(change).toHaveBeenLastCalledWith([]);
  expect(inventory()).toBeNull();
});

it("keeps the preview and explains a failed ID allocation without partial additions", async () => {
  const change = vi.fn();
  const choose = async () => ({ nodes: [first, second], warnings: [] });
  render(<ImportPanel choose={choose} onInventoryChange={change} />);
  pick();
  fireEvent.click(await screen.findByText("Select all eligible"));
  vi.stubGlobal("crypto", { randomUUID: () => "collision" });
  try {
    fireEvent.click(screen.getByText("Add selected (2)"));
    expect(screen.getByRole("alert").textContent).toContain("unique offline node ID");
    expect(screen.getAllByRole("checkbox", { checked: true })).toHaveLength(2);
    expect(change).not.toHaveBeenCalled();
    expect(inventory()).toBeNull();
  } finally {
    vi.unstubAllGlobals();
  }
  fireEvent.click(screen.getByText("Add selected (2)"));
  expect(change).toHaveBeenCalledOnce();
  expect(screen.queryByRole("alert")).toBeNull();
});

it("keeps reviewed node imports and undo unchanged when PIN authorization is cancelled", async () => {
  const commit = vi.fn().mockResolvedValueOnce("Node change cancelled.").mockResolvedValueOnce(undefined)
    .mockResolvedValueOnce("Node change cancelled.").mockResolvedValueOnce(undefined);
  render(<ImportPanel choose={async () => ({ nodes: [first], warnings: [] })} commit={commit} />);
  pick();
  fireEvent.click(await screen.findByRole("checkbox"));
  fireEvent.click(screen.getByText("Add selected (1)"));
  await screen.findByText("Node change cancelled.");
  expect(inventory()).toBeNull();
  expect(screen.getByRole("checkbox")).toHaveProperty("checked", true);
  fireEvent.click(screen.getByText("Add selected (1)"));
  await screen.findByRole("list", { name: "Imported nodes" });
  fireEvent.click(screen.getByText("Undo last import"));
  await screen.findByText("Node change cancelled.");
  expect(inventory()).not.toBeNull();
  fireEvent.click(screen.getByText("Undo last import"));
  await screen.findByText("Last import undone.");
  expect(inventory()).toBeNull();
});
