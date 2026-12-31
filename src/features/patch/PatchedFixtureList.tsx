import { memo, useId, useMemo, useState } from "react";
import type { Fixture, Profile } from "../../domain/fixtures";
import "./patchedFixtureList.css";

type Props = {
  fixtures: readonly Fixture[];
  library: readonly Profile[];
  selectedId: string | null;
  onSelect: (id: string) => void;
  onVisibility: (id: string, visible: boolean) => void;
};

const pageSize = 50;

export const PatchedFixtureList = memo(function PatchedFixtureList({ fixtures, library, selectedId, onSelect, onVisibility }: Props) {
  const title = useId();
  const [search, setSearch] = useState("");
  const [page, setPage] = useState(0);
  const query = search.trim().toLocaleLowerCase();
  const index = useMemo(() => {
    const profiles = new Map(library.map(profile => [profile.id, {
      name: profile.name, modes: new Map(profile.modes.map(mode => [mode.id, mode.name])),
    }]));
    return fixtures.map(fixture => {
      const profile = profiles.get(fixture.profileId);
      return { fixture, text: [fixture.name, fixture.id, profile?.name, profile?.modes.get(fixture.modeId), `${fixture.universe}.${fixture.address}`]
        .filter(Boolean).join(" ").toLocaleLowerCase() };
    });
  }, [fixtures, library]);
  const visible = useMemo(() => fixtures.filter(f => !f.hiddenFromPlot).length, [fixtures]);
  const matches = useMemo(() => index.filter(item => item.text.includes(query)).map(item => item.fixture), [index, query]);
  const selectedIndex = matches.findIndex(fixture => fixture.id === selectedId);
  const lastPage = Math.max(0, Math.ceil(matches.length / pageSize) - 1);
  const activePage = Math.min(page, lastPage);
  const start = activePage * pageSize;
  const end = Math.min(start + pageSize, matches.length);
  return <section className="patched-fixture-list" aria-labelledby={title}>
    <h2 id={title}>Patched fixtures <span>{fixtures.length}</span></h2>
    <label>Search patched fixtures
      <input type="search" value={search} placeholder="Name, profile or U.address"
        onChange={event => { setSearch(event.target.value); setPage(0); }} />
    </label>
    <p className="patched-fixture-summary">{visible} visible on plot · {matches.length} matching</p>
    {lastPage > 0 && <nav className="patched-fixture-pages" aria-label="Patched fixture pages">
      <button type="button" disabled={activePage === 0} onClick={() => setPage(activePage - 1)}>Previous</button>
      <span aria-live="polite">{start + 1}–{end} of {matches.length}</span>
      <button type="button" disabled={activePage === lastPage} onClick={() => setPage(activePage + 1)}>Next</button>
      {selectedIndex >= 0 && (selectedIndex < start || selectedIndex >= end) &&
        <button type="button" onClick={() => setPage(Math.floor(selectedIndex / pageSize))}>Show selected</button>}
    </nav>}
    <ul>
      {matches.slice(start, end).map(fixture => <li key={fixture.id} data-selected={fixture.id === selectedId}>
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
});
