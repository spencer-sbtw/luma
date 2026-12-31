import { expect, it } from "vitest";
import type { Fixture } from "../../domain/fixtures";
import { createFixtureMarkerProjector } from "./FixtureLight";
import { staleMs, type Frame } from "../../domain/frames";

it("projects 502 fixtures and only replaces markers whose values or freshness changed", () => {
  const fixtures: Fixture[] = Array.from({ length: 502 }, (_, i) => ({
    id: String(i), name: `Fixture ${i}`, profileId: "dimmer", modeId: "single",
    universe: 1, address: i + 1, x: 0, y: 0,
  }));
  const project = createFixtureMarkerProjector(fixtures);
  const frame = (slots: readonly number[], ageMs = 0): Frame => ({ universe: 1, slots, ageMs });
  const slots = Array<number>(512).fill(0);
  const first = project([frame(slots)]);
  expect(first).toHaveLength(502);
  expect(project([frame([...slots], 20)])).toBe(first);
  const changed = [...slots]; changed[501] = 255;
  const next = project([frame(changed)]);
  expect(next.filter((marker, i) => marker !== first[i])).toHaveLength(1);
  expect(next[501]?.level).toBe("100%");
  const stale = project([frame(changed, staleMs)]);
  expect(stale.every(marker => marker.level === "Stale")).toBe(true);
  expect(project([frame(changed, staleMs + 1)])).toBe(stale);
  const partial = project([frame(changed.slice(0, 500))]);
  expect(partial[501]?.level).toBe("Partial");
  expect(partial[499]?.level).toBe("0%");
  const missing = project([]);
  expect(missing.every(marker => marker.level === "Missing")).toBe(true);
  expect(project([frame(changed)])[501]?.level).toBe("100%");
});
