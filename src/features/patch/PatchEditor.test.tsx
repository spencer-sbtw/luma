// @vitest-environment jsdom
import { useState } from "react";
import { cleanup, fireEvent, render, screen } from "@testing-library/react";
import { afterEach, expect, it, vi } from "vitest";
import { newFixture, profiles, type Fixture } from "../../domain/fixtures";
import { PatchEditor } from "./PatchEditor";

afterEach(cleanup);

function setup(initial: Fixture[] = []) {
  const changed = vi.fn<(next: Fixture[]) => void>();
  function Host() {
    const [fixtures, setFixtures] = useState(initial);
    const [selectedId, select] = useState<string | null>(initial[0]?.id ?? null);
    return <PatchEditor fixtures={fixtures} selectedId={selectedId} onSelect={select}
      onChange={next => { changed(next); setFixtures(next); }} />;
  }
  render(<Host />);
  return changed;
}

function change(label: string, value: string) {
  fireEvent.change(screen.getByLabelText(label), { target: { value } });
}

function click(name: string) {
  fireEvent.click(screen.getByRole("button", { name }));
}

it("patches a selected profile and mode and keeps identity on edit", () => {
  const changed = setup();
  const profile = profiles.find(item => item.modes.length > 1)!;
  const mode = profile.modes[1]!;
  change("Fixture name", "  Stage right  ");
  change("Profile", profile.id);
  change("Mode", mode.id);
  change("sACN universe", "23");
  change("DMX address", "101");
  click("Add fixture");
  const fixture = changed.mock.calls[0]![0][0]!;
  expect(fixture).toMatchObject({
    name: "Stage right", profileId: profile.id, modeId: mode.id, universe: 23, address: 101,
  });
  change("DMX address", "200");
  click("Apply changes");
  expect(changed).toHaveBeenLastCalledWith([{ ...fixture, address: 200 }]);
});

it("keeps the previous patch when a draft overlaps or is out of range", () => {
  const first = newFixture([]);
  const changed = setup([first]);
  change("Fixture", "");
  change("sACN universe", String(first.universe));
  change("DMX address", String(first.address));
  expect(screen.getByRole("alert").textContent).toMatch(/overlap/i);
  click("Add fixture");
  change("DMX address", "513");
  expect(screen.getByRole("alert")).toBeTruthy();
  click("Add fixture");
  expect(changed).not.toHaveBeenCalled();
  change("Fixture", first.id);
  expect(screen.queryByRole("alert")).toBeNull();
});

it("shows an unknown profile and requires confirmation before removal", () => {
  const changed = setup([{ ...newFixture([]), profileId: "unknown" }]);
  expect(screen.getByRole("alert")).toBeTruthy();
  click("Remove");
  expect(changed).not.toHaveBeenCalled();
  click("Confirm removal");
  expect(changed).toHaveBeenCalledWith([]);
});

it("preserves a plot movement made while a patch draft is open", () => {
  const original = newFixture([]);
  const props = { selectedId: original.id, onChange: vi.fn(), onSelect: vi.fn() };
  const { rerender } = render(<PatchEditor {...props} fixtures={[original]} />);
  change("Fixture name", "Downstage");
  const moved = { ...original, x: 42, y: 61 };
  rerender(<PatchEditor {...props} fixtures={[moved]} />);
  click("Apply changes");
  expect(props.onChange).toHaveBeenCalledWith([{ ...moved, name: "Downstage" }]);
});

it("finds a free position if a marker moved onto the pending draft", () => {
  const existing = newFixture([]);
  const draft = newFixture([existing]);
  const props = { selectedId: null, onChange: vi.fn(), onSelect: vi.fn() };
  const { rerender } = render(<PatchEditor {...props} fixtures={[existing]} />);
  const occupied = { x: draft.x, y: draft.y };
  rerender(<PatchEditor {...props} fixtures={[{ ...existing, ...occupied }]} />);
  click("Add fixture");
  expect(props.onChange.mock.calls[0]![0][1]).not.toMatchObject(occupied);
});

it("saves fixture plot settings only when changes are applied and keeps its patch", () => {
  const fixture = newFixture([]);
  const changed = setup([fixture]);
  change("Rotation (degrees)", "90");
  fireEvent.click(screen.getByLabelText("Invert pan"));
  fireEvent.click(screen.getByLabelText("Invert tilt"));
  expect(changed).not.toHaveBeenCalled();
  click("Apply changes");
  expect(changed).toHaveBeenCalledWith([{ ...fixture, rotationDeg: 90, panInvert: true, tiltInvert: true }]);
  change("Rotation (degrees)", "180");
  click("Discard");
  expect(screen.getByLabelText("Rotation (degrees)")).toHaveProperty("value", "90");
});
