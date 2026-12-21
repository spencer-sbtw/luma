import { z } from "zod";
import type { Profile } from "../../domain/fixtures";
import { fixtureAttributeV1Schema } from "../../domain/project";

const title = z.string().min(1).refine(value => Array.from(value).length <= 64 && !!value.trim());
const slot = z.strictObject({ attribute: fixtureAttributeV1Schema, offset: z.int().min(1).max(512) });
const mode = z.strictObject({
  name: title,
  footprint: z.int().min(1).max(512),
  slots: z.array(slot).max(6),
}).refine(value => value.slots.every(item => item.offset <= value.footprint)
  && new Set(value.slots.map(item => item.offset)).size === value.slots.length
  && new Set(value.slots.map(item => item.attribute)).size === value.slots.length);
const entry = z.strictObject({
  key: z.string().regex(/^[a-z0-9][a-z0-9-]{0,79}\/[a-z0-9][a-z0-9-]{0,79}$/),
  manufacturer: title,
  name: title,
  modes: z.array(mode).min(1).max(128),
}).refine(value => new Set(value.modes.map(candidate => candidate.name)).size === value.modes.length);

export const catalogSchema = z.strictObject({
  sourceCommit: z.string().regex(/^[0-9a-f]{40}$/),
  fixtures: z.array(entry).min(1).max(10000),
}).refine(value => new Set(value.fixtures.map(candidate => candidate.key)).size === value.fixtures.length);
export type OflFixture = z.infer<typeof entry>;
export type OflMode = z.infer<typeof mode>;

export function findFixtures(fixtures: readonly OflFixture[], query: string) {
  const terms = query.trim().toLowerCase().split(/\s+/u).filter(Boolean);
  return fixtures.filter(fixture => {
    const name = [fixture.manufacturer, fixture.name, fixture.key].join(" ").toLowerCase();
    return terms.every(term => name.includes(term));
  });
}

export function makeOflProfile(fixture: OflFixture, selected: OflMode): Profile {
  return {
    id: "ofl:" + fixture.key,
    name: Array.from(fixture.manufacturer + " " + fixture.name).slice(0, 64).join(""),
    source: "Open Fixture Library",
    modes: [{
      id: selected.name,
      name: selected.name,
      footprint: selected.footprint,
      channels: Object.fromEntries(selected.slots.map(({ attribute, offset }) => [attribute, offset])),
    }],
  };
}

export async function loadOflCatalog() {
  const { default: data } = await import("./ofl-catalog.json");
  return catalogSchema.parse(data);
}
