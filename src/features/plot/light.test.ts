import { expect, it } from "vitest";
import { staleMs } from "../../domain/frames";
import type { Mode } from "../../domain/fixtures";
import { projectLight } from "./light";

const wash: Mode = {
  id: "wash",
  name: "Wash",
  footprint: 6,
  channels: { intensity: 1, blue: 2, red: 3, green: 4, white: 5, amber: 6 },
};
const dimmer: Mode = { ...wash, footprint: 1, channels: { intensity: 1 } };
const frame = { universe: 1, ageMs: 0, slots: Object.freeze([99, 128, 10, 250, 50, 20, 10]) };

it("applies one-based, reordered channels, additive white and amber, then intensity", () => {
  expect(projectLight(wash, 2, frame)).toEqual({
    state: "Current", rgb: [128, 38, 15], percent: 50,
  });
});

it("renders a dimmer at slot 512 and distinguishes zero from missing data", () => {
  const end = { ...frame, slots: [...Array<number>(511).fill(0), 255] };
  expect(projectLight(dimmer, 512, end)).toEqual({
    state: "Current", rgb: [255, 255, 255], percent: 100,
  });
  expect(projectLight(dimmer, 1, end)).toEqual({
    state: "Current", rgb: [0, 0, 0], percent: 0,
  });
  expect(projectLight(dimmer, 1, undefined)).toEqual({ state: "Missing" });
});

it("uses peak colour level when a mode has no master dimmer", () => {
  const colour = { ...wash, channels: { red: 3, green: 4, blue: 2 } };
  expect(projectLight(colour, 2, frame)).toEqual({
    state: "Current", rgb: [250, 50, 10], percent: 98,
  });
});

it("never presents stale, short or unsupported data as current light", () => {
  expect(projectLight(wash, 2, { ...frame, ageMs: staleMs - 1 }).state).toBe("Current");
  expect(projectLight(wash, 2, { ...frame, ageMs: staleMs })).toEqual({ state: "Stale" });
  expect(projectLight(wash, 3, frame)).toEqual({ state: "Partial" });
  expect(projectLight(undefined, 1, frame)).toEqual({ state: "Unsupported" });
  expect(projectLight({ ...wash, channels: {} }, 1, frame)).toEqual({ state: "Unsupported" });
});

it("projects exact per-pixel channel offsets with the fixture master dimmer", () => {
  const pixelMode: Mode = { ...wash, footprint: 9, channels: { intensity: 1 },
    pixels: [{ red: 2, green: 3, blue: 4 }, { red: 5, green: 6, blue: 7, intensity: 8 }, {}] };
  const result = projectLight(pixelMode, 2, { ...frame, slots: [99, 128, 255, 0, 0, 0, 0, 255, 128, 0] });
  expect(result).toMatchObject({ state: "Current", pixels: [
    { rgb: [128, 0, 0], percent: 50 }, { rgb: [0, 0, 64], percent: 25 }, null,
  ] });
  expect(projectLight(pixelMode, 2, { ...frame, ageMs: staleMs })).toEqual({ state: "Stale" });
});

it("uses mapped pan/tilt, fine slots and independent inversion without guessing an axis", () => {
  const movement: Mode = { ...wash, footprint: 4, channels: { pan: 1, panFine: 2, tilt: 3 } };
  const data = { ...frame, slots: [99, 128, 255, 64, 0] };
  const result = projectLight(movement, 2, data, { panInvert: true, tiltInvert: false });
  expect(result).toMatchObject({ state: "Current", colourUnsupported: true,
    direction: { pan: 1 - 33023 / 65535, tilt: 64 / 255 } });
  expect(projectLight({ ...movement, channels: { tilt: 3 } }, 2, data)).toMatchObject({
    direction: { pan: undefined, tilt: 64 / 255 },
  });
  expect(projectLight({ ...movement, channels: { panFine: 2 } }, 2, data)).toEqual({ state: "Unsupported" });
  expect(projectLight(movement, 3, data)).toEqual({ state: "Partial" });
});
