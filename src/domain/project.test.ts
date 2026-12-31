import { describe, expect, it } from "vitest";
import example from "../../contracts/project-v1.example.json";
import { projectManifestV1Schema, projectV1Schema } from "./project";

const id = (last: string) => `00000000-0000-4000-8000-0000000000${last}`;
const emptyProject = {
  schemaVersion: 1,
  id: id("01"),
  name: "Venue",
  pdfAssets: [],
  pages: [],
  fixtureTypes: [],
  fixtures: [],
  devices: [],
  placements: [],
  associations: [],
};

describe("ProjectV1 contract", () => {
  it("accepts the minimal valid offline project and strict manifest envelope", () => {
    expect(projectManifestV1Schema.parse(example)).toEqual(example);
    expect(projectManifestV1Schema.parse({ version: 1, project: emptyProject })).toEqual({
      version: 1,
      project: emptyProject,
    });
  });

  it("rejects unknown fields and future versions without coercion", () => {
    expect(projectV1Schema.safeParse({ ...emptyProject, runtimeObservations: [] }).success).toBe(false);
    expect(projectManifestV1Schema.safeParse({ version: 2, project: emptyProject }).success).toBe(false);
    expect(projectV1Schema.safeParse({ ...emptyProject, schemaVersion: 2 }).success).toBe(false);
  });

  it("rejects duplicate UUIDs and invalid references", () => {
    const invalid = {
      ...emptyProject,
      pdfAssets: [{ id: id("02"), fileName: "plan.pdf", byteLength: 10 }],
      pages: [{ id: id("02"), assetId: id("02"), pageIndex: 0 }],
    };
    expect(projectV1Schema.safeParse(invalid).success).toBe(false);
  });

  it("accepts normalized placements and distinguishes logical addresses", () => {
    const project = {
      ...emptyProject,
      pdfAssets: [{ id: id("02"), fileName: "plan.pdf", byteLength: 10 }],
      pages: [{ id: id("03"), assetId: id("02"), pageIndex: 0 }],
      devices: [{
        id: id("04"),
        name: "Node",
        ports: [{ number: 1, direction: "output", binding: { kind: "artnet", portAddress: 0 } }],
      }],
      placements: [{
        target: { kind: "device", id: id("04") },
        pageId: id("03"),
        x: 0.5,
        y: 1,
        rotationDeg: 359.9,
      }],
    };
    expect(projectV1Schema.safeParse(project).success).toBe(true);
    expect(projectV1Schema.safeParse({
      ...project,
      placements: [{ ...project.placements[0], x: Number.NaN }],
    }).success).toBe(false);
  });

  it("rejects a project record that tries to persist observed hardware fields", () => {
    expect(projectV1Schema.safeParse({
      ...emptyProject,
      devices: [{ id: id("02"), name: "Node", ports: [], observedIp: "192.0.2.1" }],
    }).success).toBe(false);
  });
});

it("retains offline grid coordinates and permits the same mode ID on different fixture types", () => {
  const mode = { id: "Standard", name: "Standard", footprint: 1, channels: { intensity: 1 } };
  const project = {
    ...emptyProject,
    fixtureTypes: ["Fixture A", "Fixture B"].map(name => ({ id: name, name, modes: [mode] })),
    fixtures: [{
      id: id("02"), name: "Fixture 1", typeId: "Fixture A", modeId: "Standard", patchBreaks: [],
      gridPosition: { x: 23.5, y: 42 }, source: "import-fixture-1",
    }],
    devices: [{
      id: id("03"), name: "Rack", ports: [], gridPosition: { x: 0, y: 100 }, offlineIp: "192.0.2.10",
    }],
  };
  expect(projectV1Schema.parse(project)).toEqual(project);
  expect(projectV1Schema.safeParse({
    ...project, fixtureTypes: [{ ...project.fixtureTypes[0], modes: [mode, mode] }],
  }).success).toBe(false);
  expect(projectV1Schema.safeParse({
    ...project, devices: [{ ...project.devices[0], gridPosition: { x: -1, y: 0 } }],
  }).success).toBe(false);
});

it("round-trips optional fixture visual data and rejects out-of-range pixel slots and rotations", () => {
  const mode = { id: "Pixel", name: "Pixel", footprint: 7, channels: { pan: 1, panFine: 2, tilt: 3 },
    pixels: [{ red: 4, green: 5 }, { red: 6, green: 7 }] };
  const fixture = { id: id("02"), name: "Fixture", typeId: "Head", modeId: "Pixel", patchBreaks: [],
    gridPosition: { x: 23, y: 42 }, hiddenFromPlot: true, panInvert: true, tiltInvert: false, rotationDeg: 90 };
  const project = { ...emptyProject, fixtureTypes: [{ id: "Head", name: "Head", modes: [mode] }], fixtures: [fixture] };
  expect(projectV1Schema.parse(project)).toEqual(project);
  expect(projectV1Schema.safeParse({ ...project, fixtures: [{ ...fixture, rotationDeg: 360 }] }).success).toBe(false);
  expect(projectV1Schema.safeParse({ ...project, fixtureTypes: [{ ...project.fixtureTypes[0], modes: [{ ...mode, pixels: [{ red: 8 }] }] }] }).success).toBe(false);
  expect(projectV1Schema.safeParse({ ...project, fixtureTypes: [{ ...project.fixtureTypes[0], modes: [{ ...mode, pixels: [{ pan: 1 }] }] }] }).success).toBe(false);
});

it("preserves independent bounded fixture and node marker sizes", () => {
  const mode = { id: "dim", name: "Dimmer", footprint: 1, channels: { intensity: 1 } };
  const fixture = { id: id("02"), name: "Fixture", typeId: "Dimmer", modeId: "dim", patchBreaks: [], markerSize: 4 };
  const node = { id: id("03"), name: "Node", ports: [], markerSize: 48 };
  const project = { ...emptyProject, fixtureTypes: [{ id: "Dimmer", name: "Dimmer", modes: [mode] }], fixtures: [fixture], devices: [node] };
  expect(projectV1Schema.parse(project)).toEqual(project);
  expect(projectV1Schema.safeParse({ ...project, fixtures: [{ ...fixture, markerSize: 3 }] }).success).toBe(false);
  expect(projectV1Schema.safeParse({ ...project, devices: [{ ...node, markerSize: 49 }] }).success).toBe(false);
});
