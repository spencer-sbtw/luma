import { expect, it } from "vitest";
import contract from "../../contracts/project-v1.schema.json";
import { browserVenueSchema } from "./browserVenue";
import { maxFixtures } from "./fixtures";
import { projectV1Schema } from "./project";
import { importShow, showSchema } from "./show";

const id = (n: number) => "00000000-0000-4000-8000-" + n.toString(16).padStart(12, "0");

it("accepts a 505-fixture show and keeps the cap aligned across all frontend boundaries", () => {
  const rows = Array.from({ length: maxFixtures + 1 }, (_, i) => ({
    id: id(i + 2), name: "Test fixture " + (i + 1), x: 10, y: 10,
    universe: 1 + Math.floor(i / 512), address: (i % 512) + 1, footprint: null, channels: {},
  }));
  const show = (count: number) => ({
    profiles: [{ key: "ma2:Test Dimmer", name: "Test", mode: "Dimmer", footprint: 1, channels: { intensity: 1 } }],
    warnings: [],
    fixtures: rows.slice(0, count).map(row => ({
      key: row.id, name: row.name, profile: "ma2:Test Dimmer", mode: "Dimmer", universe: row.universe, address: row.address,
    })),
  });
  const venue = (count: number) => ({ markers: rows.slice(0, count), devices: [], page: null, placements: [] });
  const project = (count: number) => ({
    schemaVersion: 1, id: id(1), name: "Capacity test", pdfAssets: [], pages: [], devices: [], placements: [], associations: [],
    fixtureTypes: [{ id: "test", name: "Dimmer", modes: [{ id: "test", name: "Dimmer", footprint: 1, channels: {} }] }],
    fixtures: rows.slice(0, count).map(row => ({
      id: row.id, name: row.name, typeId: "test", modeId: "test", patchBreaks: [],
    })),
  });
  expect(contract.$defs.project.properties.fixtures.maxItems).toBe(maxFixtures);
  const imported = importShow(showSchema.parse(show(505)), []).fixtures;
  expect(imported).toHaveLength(505);
  expect(imported.every(({x, y}) => x >= 0 && x <= 100 && y >= 0 && y <= 100)).toBe(true);
  for (const count of [505, maxFixtures]) {
    expect(showSchema.safeParse(show(count)).success).toBe(true);
    expect(browserVenueSchema.safeParse(venue(count)).success).toBe(true);
    expect(projectV1Schema.safeParse(project(count)).success).toBe(true);
  }
  expect(showSchema.safeParse(show(maxFixtures + 1)).success).toBe(false);
  expect(browserVenueSchema.safeParse(venue(maxFixtures + 1)).success).toBe(false);
  expect(projectV1Schema.safeParse(project(maxFixtures + 1)).success).toBe(false);
});
