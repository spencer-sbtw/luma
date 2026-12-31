export type Attribute = "intensity" | "red" | "green" | "blue" | "white" | "amber" | "pan" | "tilt" | "panFine" | "tiltFine";

export type Mode = {
  id: string;
  name: string;
  footprint: number;
  channels: Partial<Record<Attribute, number>>;
  /** Ordered per-instance colour/intensity slots, relative to the whole fixture. */
  pixels?: Partial<Record<Attribute, number>>[];
};

export type Profile = { id: string; name: string; modes: readonly Mode[]; source?: string };
export type Fixture = {
  source?: string;
  id: string;
  name: string;
  profileId: string;
  modeId: string;
  universe: number;
  address: number;
  x: number;
  y: number;
  panInvert?: boolean;
  tiltInvert?: boolean;
  rotationDeg?: number;
  hiddenFromPlot?: boolean;
  markerSize?: number;
};

// These generic personalities describe exact, one-based 8-bit channel orders.
// Profile and mode IDs are stable keys, independent of display names.
function mode(id: string, name: string, ...order: Attribute[]): Mode {
  const channels: Mode["channels"] = {};
  order.forEach((attribute, index) => { channels[attribute] = index + 1; });
  return { id, name, footprint: order.length, channels };
}

const rgb = ["red", "green", "blue"] as const;
export const profiles: readonly Profile[] = [
  { id: "dimmer", name: "Generic dimmer", modes: [mode("single", "Dimmer", "intensity")] },
  { id: "rgb", name: "Generic RGB", modes: [
    mode("rgb", "RGB", ...rgb),
    mode("irgb", "Dimmer + RGB", "intensity", ...rgb),
    mode("rgbi", "RGB + dimmer", ...rgb, "intensity"),
  ] },
  { id: "rgbw", name: "Generic RGBW", modes: [
    mode("rgbw", "RGBW", ...rgb, "white"),
    mode("irgbw", "Dimmer + RGBW", "intensity", ...rgb, "white"),
    mode("rgbwa", "RGBW + amber", ...rgb, "white", "amber"),
  ] },
];

export const maxFixtures = 512;
export const maxUniverse = 63999;
const slots = 512;

export function modeFor({ profileId, modeId }: Pick<Fixture, "profileId" | "modeId">, library = profiles) {
  return library.find(p => p.id === profileId)?.modes.find(m => m.id === modeId);
}

export function validateFixture(fixture: Fixture, others: readonly Fixture[], library = profiles): string[] {
  const errors: string[] = [];
  const { name, address, universe } = fixture;
  if (fixture.rotationDeg !== undefined && (!Number.isFinite(fixture.rotationDeg) || fixture.rotationDeg < 0 || fixture.rotationDeg >= 360)) {
    errors.push("Choose a rotation from 0 to less than 360 degrees.");
  }
  if (!name.trim() || Array.from(name).length > 64) errors.push("Enter a name of 1 to 64 characters.");
  if (others.length >= maxFixtures && !others.some(f => f.id === fixture.id)) {
    errors.push(`This session supports up to ${maxFixtures} fixtures.`);
  }
  if (!Number.isInteger(universe) || universe < 1 || universe > maxUniverse) {
    errors.push("Choose an sACN universe from 1 to 63999.");
  }
  const mode = modeFor(fixture, library);
  if (!mode) errors.push("Missing profile or mode. Choose a registered mode.");
  if (!Number.isInteger(address) || address < 1 || address > slots) {
    errors.push("Enter a DMX address from 1 to 512.");
  } else if (mode) {
    const end = address + mode.footprint - 1;
    if (end > slots) errors.push("The fixture footprint extends beyond address 512.");
    for (const other of others) {
      if (other.id === fixture.id || other.universe !== universe) continue;
      const occupied = modeFor(other, library);
      if (!occupied) errors.push(`Resolve the missing profile for ${other.name} first.`);
      else if (address <= other.address + occupied.footprint - 1 && end >= other.address) {
        errors.push(`Address range overlaps ${other.name} on universe ${universe}.`);
      }
    }
  }
  return errors;
}

export function nextPosition(fixtures: readonly Fixture[]) {
  // Fill empty spaces first, then offset each successive layer.
  const occupied = new Set(fixtures.map(f => [f.x, f.y].join(",")));
  for (let i = 0; i < maxFixtures; i++) {
    const layer = Math.floor(i / 30);
    const x = 9 + (i % 6) * 15 + (layer % 3) * 4;
    const y = 8 + (Math.floor(i / 6) % 5) * 19 + Math.floor(layer / 3) * 5;
    if (x <= 100 && y <= 100 && !occupied.has([x, y].join(","))) return { x, y };
  }
  // Dense fallback for large imports; keep all markers in the visible grid.
  for (let y = 2; y <= 98; y += 4) {
    for (let x = 2; x <= 98; x += 4) {
      if (!occupied.has([x, y].join(","))) return { x, y };
    }
  }
  throw new Error("No free position");
}

export function entityId() {
  // Custom-scheme webviews may expose getRandomValues without randomUUID.
  if (crypto.randomUUID) return crypto.randomUUID();
  const bytes = crypto.getRandomValues(new Uint8Array(16));
  bytes[6] = (bytes[6]! & 15) | 64;
  bytes[8] = (bytes[8]! & 63) | 128;
  return Array.from(bytes, (byte, i) =>
    ([4, 6, 8, 10].includes(i) ? "-" : "") + byte.toString(16).padStart(2, "0")
  ).join("");
}

export function newFixture(fixtures: readonly Fixture[], library = profiles): Fixture {
  const index = fixtures.length;
  const last = fixtures.at(-1);
  let universe = last?.universe ?? 1;
  let address = last ? last.address + (modeFor(last, library)?.footprint ?? 0) : 1;
  if (address > slots && universe < maxUniverse) {
    universe++;
    address = 1;
  }
  return {
    id: entityId(), name: `Fixture ${index + 1}`,
    profileId: "dimmer", modeId: "single", universe, address,
    ...nextPosition(fixtures),
  };
}
