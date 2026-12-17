import type { Attribute, Mode } from "../../domain/fixtures";
import { staleMs, type Frame } from "../../domain/frames";

type Light =
  | { state: "Current"; rgb: [number, number, number]; percent: number }
  | { state: "Missing" | "Stale" | "Partial" | "Unsupported" };

// Address and mode channels are one-based. Frame slots exclude the DMX start code.
export function projectLight(mode: Mode | undefined, address: number, frame?: Frame): Light {
  if (!mode) return { state: "Unsupported" };
  if (!frame) return { state: "Missing" };
  if (frame.ageMs >= staleMs) return { state: "Stale" };
  const start = address - 1;
  if (frame.slots.length < start + mode.footprint) return { state: "Partial" };

  const read = (attribute: Attribute, fallback = 0) => {
    const channel = mode.channels[attribute];
    return channel === undefined ? fallback : frame.slots[start + channel - 1]!;
  };
  const dimmer = read("intensity", 255);
  const scale = (value: number) => Math.round(Math.min(255, value) * dimmer / 255);
  // Approximate white and amber emitters as additive RGB, with a neutral dimmer-only lamp.
  const white = read("white", Object.keys(mode.channels).length === 1 &&
    mode.channels.intensity !== undefined ? 255 : 0);
  const amber = read("amber");
  const rgb: [number, number, number] = [
    scale(read("red") + white + amber),
    scale(read("green") + white + amber / 2),
    scale(read("blue") + white),
  ];
  const level = mode.channels.intensity === undefined ? Math.max(...rgb) : dimmer;
  return { state: "Current", rgb, percent: Math.round(level * 100 / 255) };
}
