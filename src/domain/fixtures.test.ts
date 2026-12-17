import { expect, it, vi } from "vitest";
import { modeFor, newFixture, profiles, validateFixture } from "./fixtures";

const base = { ...newFixture([]), profileId: "rgbw", modeId: "irgbw", address: 508 };

it("creates UUIDv4 identities in a webview without randomUUID", () => {
  vi.stubGlobal("crypto", { getRandomValues: crypto.getRandomValues.bind(crypto) });
  try {
    expect(newFixture([]).id).toMatch(/^[a-f0-9]{8}-[a-f0-9]{4}-4[a-f0-9]{3}-[89ab][a-f0-9]{3}-[a-f0-9]{12}$/);
  } finally {
    vi.unstubAllGlobals();
  }
});

it("keeps registered mode IDs unique and channel offsets within their footprints", () => {
  expect(new Set(profiles.map(p => p.id)).size).toBe(profiles.length);
  for (const profile of profiles) {
    expect(new Set(profile.modes.map(m => m.id)).size).toBe(profile.modes.length);
    for (const mode of profile.modes) {
      expect(Object.values(mode.channels)).toEqual(Array.from({ length: mode.footprint }, (_, i) => i + 1));
    }
  }
});

it("accepts exact slot 512 and excludes the fixture being edited", () => {
  expect(validateFixture({ ...base, universe: 63999 }, [])).toEqual([]);
  expect(validateFixture(base, [base])).toEqual([]);
  expect(newFixture([base])).toMatchObject({ universe: 2, address: 1 });
  expect(modeFor(base)?.channels.white).toBe(5);
});

it.each([{ universe: 0 }, { universe: 64000 }, { universe: 2.1 }, { address: 509 },
  { address: 0 }, { address: NaN }, { address: 1.1 }, { profileId: "absent" },
  { modeId: "unknown" }, { name: " " }])("rejects invalid patches %#", patch => {
  expect(validateFixture({ ...base, ...patch }, []).length).toBeGreaterThan(0);
});

it("reports intersecting footprints only on the same universe", () => {
  const other = { ...newFixture([]), address: 512 };
  expect(validateFixture(other, [base]).join()).toContain("overlaps");
  expect(validateFixture(base, [other]).join()).toContain("overlaps");
  expect(validateFixture({ ...other, address: 507 }, [base])).toEqual([]);
  expect(validateFixture({ ...other, universe: 2 }, [base])).toEqual([]);
});
