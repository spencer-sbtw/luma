import { memo, useMemo } from "react";
import { profiles, type Fixture, type Mode, type Profile } from "../../domain/fixtures";
import { staleMs, type Frame } from "../../domain/frames";
import { projectLight } from "./light";

export type LivePlot = {
  fixtures: readonly Fixture[];
  frames: readonly Frame[];
  library?: readonly Profile[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

function makeMarker(fixture: Fixture, mode: Mode | undefined, frame: Frame | undefined) {
    const light = projectLight(mode, fixture.address, frame, fixture);
    const level = light.state === "Current" ? light.colourUnsupported ? "Movement only" : `${light.percent}%` : light.state;
    const detail = light.state === "Current"
      ? [
        light.colourUnsupported ? "Colour unavailable" : `${light.pixels ? "Pixel peak" : mode?.channels.intensity ? "Intensity" : "Peak"} ${level} · RGB ${light.rgb.join(" / ")}`,
        light.pixels ? `${light.pixels.filter(Boolean).length} of ${light.pixels.length} mapped pixel cells` : "",
        light.direction ? [
          "Approx. direction (normalized DMX)",
          light.direction.pan === undefined ? "" : `Pan ${Math.round(light.direction.pan * 100)}%`,
          light.direction.tilt === undefined ? "" : `Tilt ${Math.round(light.direction.tilt * 100)}%`,
        ].filter(Boolean).join(" · ") : "",
      ].filter(Boolean).join(" · ")
      : light.state;
    return { fixture, light, level, detail, pixelCount: mode?.pixels?.length ?? 0, label: `${fixture.name}, universe ${fixture.universe}, address ${fixture.address}, ${detail}` };
}

type Marker = ReturnType<typeof makeMarker>;

// Cache is scoped to a single plot and recreated whenever the immutable fixture
// or profile library changes. Never ignore missing, stale or truncated frames.
function sameFixtureFrame(a: Frame | undefined, b: Frame | undefined, fixture: Fixture, mode?: Mode) {
  if (!mode || a === b) return true;
  if (!a || !b) return false;
  const staleA = a.ageMs >= staleMs, staleB = b.ageMs >= staleMs;
  if (staleA || staleB) return staleA === staleB;
  const start = fixture.address - 1, end = start + mode.footprint;
  if (a.slots.length < end || b.slots.length < end) return (a.slots.length < end) === (b.slots.length < end);
  for (let i = start; i < end; i++) if (a.slots[i] !== b.slots[i]) return false;
  return true;
}

export function createFixtureMarkerProjector(fixtures: readonly Fixture[], library = profiles) {
  const byProfile = new Map<string, Map<string, Mode>>();
  for (const profile of library) {
    if (byProfile.has(profile.id)) continue;
    const modes = new Map<string, Mode>();
    for (const mode of profile.modes) if (!modes.has(mode.id)) modes.set(mode.id, mode);
    byProfile.set(profile.id, modes);
  }
  const entries = fixtures.filter(fixture => !fixture.hiddenFromPlot).map(fixture => ({
    fixture, mode: byProfile.get(fixture.profileId)?.get(fixture.modeId),
  }));
  let previousFrames = new Map<number, Frame>();
  let previous: Marker[] | undefined;
  return (frames: readonly Frame[]) => {
    const byUniverse = new Map(frames.map(frame => [frame.universe, frame]));
    let changed = !previous;
    const next = entries.map(({ fixture, mode }, index) => {
      const frame = byUniverse.get(fixture.universe);
      if (previous && sameFixtureFrame(previousFrames.get(fixture.universe), frame, fixture, mode)) return previous[index]!;
      changed = true;
      return makeMarker(fixture, mode, frame);
    });
    previousFrames = byUniverse;
    if (changed) previous = next;
    return previous!;
  };
}

export function fixtureMarkers(fixtures: readonly Fixture[], frames: readonly Frame[], library?: readonly Profile[]) {
  return createFixtureMarkerProjector(fixtures, library)(frames);
}

export function useFixtureMarkers(fixtures: readonly Fixture[], frames: readonly Frame[], library?: readonly Profile[]) {
  const project = useMemo(() => createFixtureMarkerProjector(fixtures, library), [fixtures, library]);
  return useMemo(() => project(frames), [project, frames]);
}

export const FixtureLight = memo(function FixtureLight({ marker: { fixture, light, level, pixelCount } }: { marker: Marker }) {
  const current = light.state === "Current" ? light : undefined;
  const pixels = current?.pixels ?? (pixelCount ? Array<null>(pixelCount).fill(null) : undefined);
  const direction = current?.direction;
  const x = direction?.pan === undefined ? 50 : direction.pan * 100;
  const y = direction?.tilt === undefined ? 50 : (1 - direction.tilt) * 100;
  return (
    <>
      <span className="plot-fixture-symbol" aria-hidden="true" style={{ transform: `rotate(${fixture.rotationDeg ?? 0}deg)` }}>
        {pixels ? (
          <span className="plot-pixels" style={{ gridTemplateColumns: `repeat(${Math.ceil(Math.sqrt(pixels.length))}, minmax(0, 1fr))` }}>
            {pixels.map((pixel, i) => <span key={i} className="plot-pixel" title={`Pixel ${i + 1}`}
              style={pixel ? { background: `rgb(${pixel.rgb.join(",")})` } : undefined} />)}
          </span>
        ) : <span className="plot-lamp" style={current && !current.colourUnsupported ? {
          background: `rgb(${current.rgb.join(",")})`,
          boxShadow: `0 0 calc(var(--plot-marker-size, 37px) * .6) rgb(${current.rgb.join(",")})`,
        } : undefined} />}
        {direction && <svg className="plot-direction" viewBox="0 0 100 100" aria-hidden="true">
          <line x1="50" y1="50" x2={x} y2={y} />
          <circle cx={x} cy={y} r="8" />
        </svg>}
      </span>
      <span className="plot-caption">
        <span>{fixture.name}</span>
        <strong>{level}</strong>
      </span>
    </>
  );
});

export function FixtureDetails({ marker: selected }: { marker: Marker }) {
  return (
    <p className="plot-details">
      <strong>{selected.fixture.name}</strong> · U{selected.fixture.universe} / {selected.fixture.address}
      {" · "}{selected.detail}
    </p>
  );
}
