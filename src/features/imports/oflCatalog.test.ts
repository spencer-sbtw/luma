import { describe, expect, it } from "vitest";
import { findFixtures, loadOflCatalog, makeOflProfile, catalogSchema } from "./oflCatalog";
import { fixtureTypeV1Schema } from "../../domain/project";

describe("Open Fixture Library catalogue", () => {
  it("builds an offline project profile with a real static mode and exact one-based attributes", async () => {
    const catalogue = await loadOflCatalog();
    const matches = findFixtures(catalogue.fixtures, "Showtec phantom 3r");
    const fixture = matches.find(row => row.key === "showtec/phantom-3r-beam")!;
    const mode = fixture.modes.find(candidate => candidate.footprint === 10)!;
    const profile = makeOflProfile(fixture, mode);
    expect(profile.id).toBe("ofl:showtec/phantom-3r-beam");
    expect(profile.modes).toHaveLength(1);
    expect(profile.modes[0]).toMatchObject({ footprint: 10, channels: { intensity: 3 } });
    expect(profile.modes[0]?.channels.red).toBeUndefined();
    expect(fixtureTypeV1Schema.safeParse({ id: profile.id, name: profile.name, modes: profile.modes }).success).toBe(true);
  });
  it("rejects mapped offsets outside the footprint and cannot select an arbitrary URL", () => {
    const fixture = {
      key: "maker/test", manufacturer: "Maker", name: "Test",
      modes: [{ name: "Two slots", footprint: 2, slots: [{ attribute: "intensity", offset: 3 }] }],
    };
    const data = { sourceCommit: "a".repeat(40), fixtures: [fixture] };
    expect(catalogSchema.safeParse(data).success).toBe(false);
    fixture.modes[0]!.slots[0]!.offset = 2;
    expect(catalogSchema.safeParse(data).success).toBe(true);
    fixture.key = "https://example.org";
    expect(catalogSchema.safeParse(data).success).toBe(false);
  });
});
