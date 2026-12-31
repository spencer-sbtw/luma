import { expect, it } from "vitest";
import { arrange, inBox, resizeSelection, translate } from "./arrange";

const items = [
  { id: "a", x: 0.75, y: 0.125 },
  { id: "b", x: 0.25, y: 0.625 },
  { id: "c", x: 0.375, y: 0.25 },
] as const;

it("clamps the group independently on each axis while preserving offsets", () => {
  expect(translate(items, 1, -1)).toEqual([
    { id: "a", x: 1, y: 0 },
    { id: "b", x: 0.5, y: 0.5 },
    { id: "c", x: 0.625, y: 0.125 },
  ]);
  expect(translate(items, -2, 2)[1]).toEqual({ id: "b", x: 0, y: 1 });
  expect(translate(items, NaN, 1)).toEqual(items);
  expect(translate([], 1, 1)).toEqual([]);
});

it.each([
  ["left", "x", 0.25], ["centerX", "x", 0.5], ["right", "x", 0.75],
  ["top", "y", 0.125], ["centerY", "y", 0.375], ["bottom", "y", 0.625],
] as const)("aligns %s relative to the selection", (action, axis, value) => {
  expect(arrange(items, action)).toEqual(items.map(item => ({ ...item, [axis]: value })));
});

it("distributes in spatial order without changing the endpoints or stacking order", () => {
  expect(arrange(items, "spreadX")).toEqual([items[0], items[1], { ...items[2], x: 0.5 }]);
  expect(arrange(items, "spreadY")).toEqual([items[0], items[1], { ...items[2], y: 0.375 }]);
  expect(arrange(items.slice(0, 2), "spreadX")).toEqual(items.slice(0, 2));
  expect(arrange([items[0]], "centerX")).toEqual([items[0]]);
  expect(arrange([], "spreadY")).toEqual([]);
});

it("selects inclusive boundaries in either drag direction", () => {
  expect(inBox(items, items[1], items[2])).toEqual([items[1], items[2]]);
  expect(inBox(items, items[2], items[1])).toEqual([items[1], items[2]]);
  expect(inBox(items, items[0], items[0])).toEqual([items[0]]);
});

it("resizes around the opposite edge and keeps identities/order; clamps and cannot flip", () => {
  const right = resizeSelection(items, "e", .25, 0);
  expect(right[0]).toEqual({ ...items[0], x: 1 });
  expect(right[1]).toEqual(items[1]);
  expect(right[2]?.x).toBeCloseTo(.4375);
  const inward = resizeSelection(items, "nw", 2, 2);
  expect(inward[1]?.x).toBeLessThan(inward[0]!.x);
  expect(inward[0]?.y).toBeLessThan(inward[1]!.y);
  expect(inward.every(p => p.x >= 0 && p.x <= 1 && p.y >= 0 && p.y <= 1)).toBe(true);
  expect(resizeSelection(items, "se", NaN, 1)).toEqual(items);
});
