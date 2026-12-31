import { modeFor, type Fixture, type Profile } from "../../domain/fixtures";
import type { Frame } from "../../domain/frames";
import { projectLight } from "./light";

export type LivePlot = {
  fixtures: readonly Fixture[];
  frames: readonly Frame[];
  library?: readonly Profile[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
};

export function fixtureMarkers(fixtures: readonly Fixture[], frames: readonly Frame[], library?: readonly Profile[]) {
  const byUniverse = new Map(frames.map(frame => [frame.universe, frame]));
  return fixtures.filter(fixture => !fixture.hiddenFromPlot).map(fixture => {
    const mode = modeFor(fixture, library);
    const light = projectLight(mode, fixture.address, byUniverse.get(fixture.universe), fixture);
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
  });
}

type Marker = ReturnType<typeof fixtureMarkers>[number];

export function FixtureLight({ marker: { fixture, light, level, pixelCount } }: { marker: Marker }) {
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
}

export function FixtureDetails({ marker: selected }: { marker: Marker }) {
  return (
    <p className="plot-details">
      <strong>{selected.fixture.name}</strong> · U{selected.fixture.universe} / {selected.fixture.address}
      {" · "}{selected.detail}
    </p>
  );
}
