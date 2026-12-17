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
  return fixtures.map(fixture => {
    const mode = modeFor(fixture, library);
    const light = projectLight(mode, fixture.address, byUniverse.get(fixture.universe));
    const level = light.state === "Current" ? `${light.percent}%` : light.state;
    const detail = light.state === "Current"
      ? `${mode?.channels.intensity ? "Intensity" : "Peak"} ${level} · RGB ${light.rgb.join(" / ")}`
      : light.state;
    return { fixture, light, level, detail, label: `${fixture.name}, universe ${fixture.universe}, address ${fixture.address}, ${detail}` };
  });
}

type Marker = ReturnType<typeof fixtureMarkers>[number];

export function FixtureLight({ marker: { fixture, light, level } }: { marker: Marker }) {
  return (
    <>
      <span className="plot-lamp" style={light.state === "Current" ? {
        background: `rgb(${light.rgb.join(",")})`,
        boxShadow: `0 0 1.4rem rgb(${light.rgb.join(",")})`,
      } : undefined} />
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
