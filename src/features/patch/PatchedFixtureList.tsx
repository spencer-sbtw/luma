import { useId, useState } from "react";
import type { Fixture, Profile } from "../../domain/fixtures";
import "./patchedFixtureList.css";

type Props = {
  fixtures: readonly Fixture[];
  library: readonly Profile[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onVisibility: (id: string, visible: boolean) => void;
};

export function PatchedFixtureList({ fixtures, library, selectedId, onSelect, onVisibility }: Props) {
  const title = useId();
  const [search, setSearch] = useState("");
  const query = search.trim().toLocaleLowerCase();
  const matches = fixtures.filter(fixture => {
    const profile = library.find(item => item.id === fixture.profileId);
    const mode = profile?.modes.find(item => item.id === fixture.modeId);
    return [fixture.name, fixture.id, profile?.name, mode?.name, `${fixture.universe}.${fixture.address}`]
      .filter(Boolean).join(" ").toLocaleLowerCase().includes(query);
  });
  return <section className="patched-fixture-list" aria-labelledby={title}>
    <h2 id={title}>Patched fixtures <span>{fixtures.length}</span></h2>
    <label>Search patched fixtures
      <input type="search" value={search} placeholder="Name, profile or U.address"
        onChange={event => setSearch(event.target.value)} />
    </label>
    <p className="patched-fixture-summary">{fixtures.filter(f => !f.hiddenFromPlot).length} visible on plot · {matches.length} matching</p>
    <ul>
      {matches.map(fixture => <li key={fixture.id} data-selected={fixture.id === selectedId}>
        <button type="button" className="patched-fixture-select" aria-label={`Select fixture ${fixture.name}`}
          aria-pressed={fixture.id === selectedId} onClick={() => onSelect(fixture.id)}>
          <strong>{fixture.name}</strong><span>{fixture.universe}.{fixture.address}</span>
        </button>
        <label className="patched-fixture-visibility">
          <input type="checkbox" checked={!fixture.hiddenFromPlot} aria-label={`Show ${fixture.name} on plot`}
            onChange={event => onVisibility(fixture.id, event.target.checked)} />
          <span>Plot</span>
        </label>
      </li>)}
    </ul>
    {matches.length === 0 && <p>{fixtures.length ? "No matching fixtures." : "No patched fixtures yet."}</p>}
  </section>;
}