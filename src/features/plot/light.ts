import type { Attribute, Fixture, Mode } from "../../domain/fixtures";
import { staleMs, type Frame } from "../../domain/frames";

type RGB = [number, number, number];
type Colour = { rgb: RGB; percent: number };
type Direction = { pan?: number; tilt?: number };
type Light =
  | ({ state: "Current"; colourUnsupported?: true; pixels?: Array<Colour | null>; direction?: Direction } & Colour)
  | { state: "Missing" | "Stale" | "Partial" | "Unsupported" };

const colourAttributes: readonly Attribute[] = ["intensity", "red", "green", "blue", "white", "amber"];

// Address and mode channels are one-based. Frame slots exclude the DMX start code.
export function projectLight(mode: Mode | undefined, address: number, frame?: Frame,
  fixture?: Pick<Fixture, "panInvert" | "tiltInvert">): Light {
  if (!mode || (!Object.keys(mode.channels).length && !mode.pixels?.length)) return { state: "Unsupported" };
  if (!frame) return { state: "Missing" };
  if (frame.ageMs >= staleMs) return { state: "Stale" };
  const start = address - 1;
  if (frame.slots.length < start + mode.footprint) return { state: "Partial" };

  function read(channels: Mode["channels"], attribute: Attribute, fallback = 0) {
    const channel = channels[attribute];
    return channel === undefined ? fallback : frame!.slots[start + channel - 1]!;
  }
  function colour(channels: Mode["channels"], master = 255): Colour | null {
    if (!colourAttributes.some(attribute => channels[attribute] !== undefined)) return null;
    const dimmer = read(channels, "intensity", 255) * master / 255;
    const scale = (value: number) => Math.round(Math.min(255, value) * dimmer / 255);
    // Approximate white and amber emitters as additive RGB; neutral dimmer-only lamp.
    const white = read(channels, "white", colourAttributes.filter(a => channels[a] !== undefined).length === 1 &&
      channels.intensity !== undefined ? 255 : 0);
    const amber = read(channels, "amber");
    const rgb: RGB = [
      scale(read(channels, "red") + white + amber),
      scale(read(channels, "green") + white + amber / 2),
      scale(read(channels, "blue") + white),
    ];
    return { rgb, percent: Math.round((channels.intensity === undefined ? Math.max(...rgb) : dimmer) * 100 / 255) };
  }
  function axis(coarse: "pan" | "tilt", fine: "panFine" | "tiltFine", invert?: boolean) {
    if (mode!.channels[coarse] === undefined) return undefined;
    const coarseValue = read(mode!.channels, coarse);
    const value = mode!.channels[fine] === undefined
      ? coarseValue / 255 : (coarseValue * 256 + read(mode!.channels, fine)) / 65535;
    return invert ? 1 - value : value;
  }
  const pan = axis("pan", "panFine", fixture?.panInvert);
  const tilt = axis("tilt", "tiltFine", fixture?.tiltInvert);
  const direction = pan === undefined && tilt === undefined ? undefined : { pan, tilt };
  const master = read(mode.channels, "intensity", 255);
  const pixels = mode.pixels?.length ? mode.pixels.map(channels =>
    colour(channels, channels.intensity !== undefined && channels.intensity === mode.channels.intensity ? 255 : master)) : undefined;
  const currentPixels = pixels?.filter((pixel): pixel is Colour => pixel !== null) ?? [];
  const whole = colour(mode.channels);
  // The pixel colours are displayed individually; summary uses the peak mapped cell,
  // not a fabricated aggregate colour. A pan-only fixture has no colour reading.
  const summary = currentPixels.length
    ? currentPixels.reduce((peak, pixel) => pixel.percent > peak.percent ? pixel : peak)
    : whole;
  if (!summary && !direction) return { state: "Unsupported" };
  return {
    state: "Current", ...(summary ?? { rgb: [0, 0, 0], percent: 0, colourUnsupported: true }),
    ...(pixels ? { pixels } : {}), ...(direction ? { direction } : {}),
  };
}
