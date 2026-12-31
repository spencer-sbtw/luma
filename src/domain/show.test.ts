import { expect, it } from "vitest";
import { newFixture, profiles } from "./fixtures";
import { fixtureTypeKey, importShow, showSchema, type Show } from "./show";

const gdtf: Show = {
  profiles: [
    { key: "Wash.gdtf", name: "Wash", mode: "Standard", footprint: 3, channels: { intensity: 1, red: 2 } },
    { key: "Wash.gdtf", name: "Wash", mode: "Extended", footprint: 4, channels: { intensity: 1, blue: 3 } },
  ],
  fixtures: [
    { key: "fixture-1", name: "Stage wash", profile: "Wash.gdtf", mode: "Standard", universe: 2, address: 1 },
    { key: "fixture-2", name: "Unpatched", profile: "Wash.gdtf", mode: "Standard", universe: 0, address: 0 },
  ],
  warnings: [],
};

it("validates the bounded backend show-import response", () => {
  expect(showSchema.parse(gdtf)).toEqual(gdtf);
  expect(showSchema.parse({ ...gdtf, fixtures: [{ ...gdtf.fixtures[0], address: 513 }] }).fixtures[0]?.address).toBe(513);
  expect(() => showSchema.parse({ ...gdtf, profiles: [{ ...gdtf.profiles[0], footprint: 513 }] })).toThrow();
});

it("imports GDTF modes and only patched fixtures without inventing addresses", () => {
  const result = importShow(gdtf, []);
  expect(result.profiles.find(profile => profile.source === "GDTF")).toMatchObject({
    name: "Wash",
    modes: [
      { id: "Standard", footprint: 3 },
      { id: "Extended", footprint: 4 },
    ],
  });
  expect(result.fixtures).toHaveLength(1);
  expect(result.fixtures[0]).toMatchObject({
    name: "Stage wash",
    profileId: "import:gdtf:Wash.gdtf",
    modeId: "Standard",
    universe: 2,
    address: 1,
  });
  expect(result.warnings.join(" ")).toContain("Unpatched");
});

it("resolves MA2 mode aliases and leaves unresolved types in preview", () => {
  const result = importShow({
    profiles: [{
      key: "ma2:Lamp Main", name: "Lamp", mode: "Main", footprint: 2,
      channels: { intensity: 1 },
    }],
    fixtures: [
      { key: "ma2:fixture:22", name: "Lamp 22", profile: "ma2:Lamp Main", mode: "", universe: 1, address: 1 },
      { key: "ma2:fixture:23", name: "Unknown", profile: "ma2:Missing", mode: "", universe: 1, address: 10 },
    ],
    warnings: [],
  }, []);
  expect(result.fixtures.map(fixture => fixture.profileId)).toEqual([
    "import:ma2:Lamp",
  ]);
  expect(result.fixtures[0]?.modeId).toBe("Main");
  expect(result.warnings.join(" ")).toContain("needs a verified fixture type and mode");
});

it("maps a patch-only MA2 export by local type number, preserving correct mode footprints", () => {
  const patch: Show = {
    profiles: [], warnings: [],
    fixtures: [
      { key: "ma2:fixture:1", name: "A", profile: "ma2:Fixture", mode: "", typeNumber: 2, universe: 1, address: 1 },
      { key: "ma2:fixture:2", name: "B", profile: "ma2:Fixture", mode: "", typeNumber: 2, universe: 1, address: 4 },
      { key: "ma2:fixture:3", name: "C", profile: "ma2:Fixture", mode: "", typeNumber: 3, universe: 1, address: 7, patchSpan: 4 },
      { key: "ma2:fixture:4", name: "D", profile: "ma2:Other", mode: "", universe: 1, address: 12 },
    ],
  };
  const rgb = profiles.find(p => p.id === "rgb")!;
  const selected = new Map([[fixtureTypeKey(patch.fixtures[0]!), { profile: rgb, modeId: "rgb" }],
    [fixtureTypeKey(patch.fixtures[2]!), { profile: rgb, modeId: "rgb" }]]);
  const result = importShow(patch, [], profiles, selected);
  expect(result.fixtures.map(f => [f.name, f.address, f.modeId])).toEqual([["A", 1, "rgb"], ["B", 4, "rgb"]]);
  expect(result.warnings.join(" ")).toContain("C needs a verified");
  expect(result.warnings.join(" ")).toContain("D needs a verified");
  selected.set(fixtureTypeKey(patch.fixtures[2]!), { profile: rgb, modeId: "irgb" });
  const complete = importShow(patch, [], profiles, selected);
  expect(complete.fixtures.map(f => [f.name, f.address, f.modeId])).toEqual([["A", 1, "rgb"], ["B", 4, "rgb"], ["C", 7, "irgb"]]);
});

it("uses MVR profile keys and fixture modes to resolve multi-mode GDTF profiles", () => {
  const result = importShow({
    ...gdtf,
    fixtures: [{
      key: "mvr-fixture",
      name: "Extended wash",
      profile: "Wash.gdtf",
      mode: "Extended",
      universe: 3,
      address: 10,
    }],
  }, []);
  expect(result.fixtures[0]).toMatchObject({
    profileId: "import:gdtf:Wash.gdtf",
    modeId: "Extended",
  });
});

it("retains existing fixtures and skips reimports and known overlaps", () => {
  const existing = newFixture([]);
  const source = {
    profiles: [{ key: "Wash.gdtf", name: "Wash", mode: "Standard", footprint: 3, channels: { intensity: 1 } }],
    fixtures: [
      { key: "first", name: "Overlap", profile: "Wash.gdtf", mode: "Standard", universe: existing.universe, address: existing.address },
    ],
    warnings: [],
  };
  const result = importShow(source, [existing], profiles);
  expect(result.fixtures).toEqual([existing]);
  expect(result.warnings.join(" ")).toContain("overlap");
  const imported = importShow(source, []);
  const repeated = importShow(source, imported.fixtures, imported.profiles);
  expect(repeated.fixtures).toEqual(imported.fixtures);
  expect(repeated.warnings.join(" ")).toContain("already imported");
});

it("does not overwrite conflicting saved fixture profiles", () => {
  const original: Show = { profiles: [{ key: "ma2:Test Main", name: "Test", mode: "Main", footprint: 1, channels: {intensity:1} }], fixtures: [], warnings: [] };
  const first = importShow(original, []);
  const conflicting: Show = { ...original, profiles: [{ ...original.profiles[0]!, footprint: 12 }] };
  const result = importShow(conflicting, [], first.profiles);
  expect(result.profiles).toEqual(first.profiles);
  expect(result.profileCount).toBe(0);
  expect(result.warnings.join(" ")).toContain("saved definition was preserved");
});

it("patches a mode with a known physical footprint but no visual channels", () => {
  const show: Show = {
    profiles: [{ key: "ma2:Nonvisual Three", name: "Nonvisual", mode: "Three", footprint: 3, channels: {} }],
    fixtures: [
      { key: "ma2:fixture:1", name: "Machine", profile: "ma2:Nonvisual Three", mode: "", universe: 1, address: 1 },
      { key: "ma2:fixture:2", name: "Overlap", profile: "ma2:Nonvisual Three", mode: "", universe: 1, address: 3 },
    ],
    warnings: [],
  };
  const result = importShow(showSchema.parse(show), []);
  expect(result.profiles.find(profile => profile.id === "import:ma2:Nonvisual")?.modes[0]).toMatchObject({
    footprint: 3, channels: {},
  });
  expect(result.fixtures.map(fixture => fixture.name)).toEqual(["Machine"]);
  expect(result.warnings.join(" ")).toContain("overlaps");
});

it("enriches an existing profile with verified movement and pixel offsets without moving its fixture", () => {
  const initial: Show = {
    profiles: [{ key: "ma2:Cell Head", name: "Cell", mode: "Head", footprint: 8, channels: { intensity: 1 } }],
    fixtures: [{ key: "ma2:fixture:1", name: "Head 1", profile: "ma2:Cell Head", mode: "", universe: 1, address: 10 }],
    warnings: [],
  };
  const first = importShow(initial, []);
  const enriched: Show = {
    ...initial, fixtures: [],
    profiles: [{ ...initial.profiles[0]!, channels: { intensity: 1, pan: 2, panFine: 3, tilt: 4 },
      pixels: [{ red: 5, green: 6 }, { red: 7, green: 8 }] }],
  };
  const result = importShow(showSchema.parse(enriched), first.fixtures, first.profiles);
  expect(result.profiles.find(p => p.name === "Cell")?.modes[0]).toMatchObject({
    footprint: 8, channels: enriched.profiles[0]!.channels, pixels: enriched.profiles[0]!.pixels,
  });
  expect(result.fixtures).toEqual(first.fixtures);
  expect(result.profileCount).toBe(1);
  const conflict = importShow({ ...enriched, profiles: [{ ...enriched.profiles[0]!, channels: { intensity: 2 } }] },
    result.fixtures, result.profiles);
  expect(conflict.profiles).toEqual(result.profiles);
  expect(conflict.warnings.join(" ")).toContain("preserved");
});

it("matches previously imported MA2 types without requiring the original fixture XML again", () => {
  const definitions: Show = {
    profiles: [
      { key: "ma2:Pixel Panel 100", name: "Pixel Panel", mode: "100", footprint: 100, channels: {}, pixels: [{ red: 1, blue: 2 }] },
      { key: "ma2:Moving Head 14ch", name: "Moving Head", mode: "14ch", footprint: 14, channels: { pan: 1 } },
      { key: "ma2:Moving Head 22ch", name: "Moving Head", mode: "22ch", footprint: 22, channels: { pan: 2 } },
    ], fixtures: [], warnings: [],
  };
  const library = importShow(definitions, []).profiles;
  const patch: Show = {
    profiles: [], warnings: [], fixtures: [
      { key: "a", name: "Panel", profile: "ma2: pixel   PANEL 100 ", mode: "", universe: 1, address: 1, patchSpan: 97 },
      { key: "b", name: "Head", profile: "ma2:Moving Head 14ch", mode: "", universe: 1, address: 101 },
      { key: "c", name: "Ambiguous", profile: "ma2:Moving Head", mode: "", universe: 1, address: 201 },
      { key: "d", name: "Too short", profile: "ma2:Pixel Panel 100", mode: "", universe: 1, address: 301, patchSpan: 101 },
    ],
  };
  const result = importShow(patch, [], library);
  expect(result.fixtures.map(f => [f.name, f.modeId])).toEqual([["Panel", "100"], ["Head", "14ch"]]);
  expect(result.warnings.join(" ")).toContain("Ambiguous needs a verified");
  expect(result.warnings.join(" ")).toContain("Too short needs a verified");
});

it("does not guess between different MA2 models sharing the same display label", () => {
  const definitions: Show = { profiles: [
    { key: "ma2:Head 14ch", name: "Head", mode: "14ch", footprint: 14, channels: { pan: 1 } },
    { key: "ma2:Head 14ch", name: "Head 14ch", mode: "", footprint: 14, channels: { pan: 2 } },
  ], fixtures: [], warnings: [] };
  const library = importShow(definitions, []).profiles;
  const patch: Show = { profiles: [], warnings: [], fixtures: [
    { key: "a", name: "Ambiguous head", profile: "ma2:Head 14ch", mode: "", universe: 1, address: 1 },
  ] };
  expect(importShow(patch, [], library).fixtures).toHaveLength(0);
});
