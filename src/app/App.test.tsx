// @vitest-environment jsdom
import { cleanup, fireEvent, render, screen, within } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import fixture from "../../contracts/workspace-v1.example.json";
import { parseWorkspace } from "../domain/workspace";
import { App } from "./App";

vi.mock("@tauri-apps/api/core", () => ({ invoke: async () => [] }));

async function showInventory() {
  HTMLDialogElement.prototype.showModal = function () { this.open = true; };
  fireEvent.click(await screen.findByRole("menuitem", { name: "View" }));
  fireEvent.click(screen.getByRole("menuitem", { name: "Simulated nodes" }));
}

afterEach(cleanup);

it("shows the offline context while waiting for the host", () => {
  render(<App load={() => new Promise(() => {})} />);
  expect(screen.getByText("Offline")).toBeTruthy();
  expect(screen.getByRole("status").textContent).toContain("Loading");
  expect(screen.queryByRole("table")).toBeNull();
});

it("distinguishes an empty simulation from an error", async () => {
  render(<App load={async () => parseWorkspace({ ...fixture, nodes: [] })} />);
  await showInventory();
  await screen.findByText("This simulation has no nodes.");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(screen.queryByRole("table")).toBeNull();
});

it("allows retry without disclosing raw errors and displays simulated ports", async () => {
  const load = vi.fn(async () => parseWorkspace(fixture))
    .mockRejectedValueOnce(new Error("internal detail"));
  render(<App load={load} />);
  expect((await screen.findByRole("alert")).textContent).not.toContain("internal detail");
  fireEvent.click(screen.getByRole("button", { name: "Try again" }));
  await showInventory();
  const table = await screen.findByRole("table", { name: /Simulated nodes/ });
  expect(screen.getByRole("heading", { level: 1 }).textContent).toBe(fixture.project.name);
  expect(within(table).getByRole("rowheader").textContent).toContain("Stage left");
  expect(within(table).getByRole("cell").textContent).toBe("4");
  expect(screen.queryByRole("alert")).toBeNull();
  expect(load).toHaveBeenCalledTimes(2);
});
