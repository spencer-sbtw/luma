import { useEffect, useMemo, useState } from "react";
import type { Profile } from "../../domain/fixtures";
import { findFixtures, loadOflCatalog, makeOflProfile, type OflFixture } from "./oflCatalog";
import "./imports.css";

export function OflPanel({ addProfile, actionLabel = "Add mode to project" }: { addProfile: (profile: Profile) => string; actionLabel?: string }) {
  const [fixtures, setFixtures] = useState<readonly OflFixture[]>([]);
  const [query, setQuery] = useState("");
  const [model, setModel] = useState("");
  const [mode, setMode] = useState("");
  const [message, setMessage] = useState("");
  const [error, setError] = useState(false);

  useEffect(() => {
    let active = true;
    void loadOflCatalog().then(catalog => {
      if (active) setFixtures(catalog.fixtures);
    }).catch(() => { if (active) setError(true); });
    return () => { active = false; };
  }, []);

  const results = useMemo(() => findFixtures(fixtures, query), [fixtures, query]);
  const selected = results.find(fixture => fixture.key === model);
  const selectedMode = selected?.modes.find(item => item.name === mode);

  return <section aria-label="Open Fixture Library" className="node-import show-import">
    <h2>Open Fixture Library</h2>
    <p>Search the bundled catalogue by manufacturer or model. Only supported static modes are listed.</p>
    {error ? <p role="alert">The offline catalogue could not be loaded.</p> : fixtures.length === 0
      ? <p role="status">Loading fixture catalogue.</p> : <>
      <label>Search fixtures<input value={query} maxLength={100} onChange={event => {
        setQuery(event.target.value); setModel(""); setMode(""); setMessage("");
      }} /></label>
      <p>{results.length} matches{results.length > 80 ? ". Showing the first 80; refine your search." : "."}</p>
      <label>Manufacturer and model<select value={model} onChange={event => {
        setModel(event.target.value); setMode(""); setMessage("");
      }}>
        <option value="">Choose a fixture</option>
        {results.slice(0, 80).map(fixture => <option key={fixture.key} value={fixture.key}>
          {fixture.manufacturer} {fixture.name}
        </option>)}
      </select></label>
      {selected && <label>DMX mode<select value={mode} onChange={event => {
        setMode(event.target.value); setMessage("");
      }}>
        <option value="">Choose the mode set on the fixture</option>
        {selected.modes.map(item => <option key={item.name} value={item.name}>
          {item.name} ({item.footprint} slots)
        </option>)}
      </select></label>}
      {selectedMode && <p>{selectedMode.footprint} DMX slots. {selectedMode.slots.length
        ? "Plot attributes: " + selectedMode.slots.map(item => item.attribute + " " + item.offset).join(", ") + "."
        : "No directly supported plot attributes. The patch footprint is still available."}</p>}
      <button type="button" disabled={!selectedMode} onClick={() => {
        if (selected && selectedMode) setMessage(addProfile(makeOflProfile(selected, selectedMode)));
      }}>{actionLabel}</button>
      {message && <p role="status">{message}</p>}
    </>}
    <small>Open Fixture Library data (MIT). See the bundled project notice for attribution.</small>
  </section>;
}
