import { useState } from "react";
import type { Show } from "../../domain/show";
import { maxUniverse } from "../../domain/fixtures";
import "./imports.css";

type Props = {
  choose: () => Promise<Show | null>;
  onOpenPatch?: () => void;
  onImport: (show: Show, selectedFixtures: ReadonlySet<number>) => {
    profileCount: number;
    fixtureCount: number;
    warnings: string[];
  };
};

const safeImportErrors = new Set([
  "Show exceeds import limits.",
  "Invalid or unsupported show file.",
  "Expected GDTF 1.1 or 1.2.",
  "Invalid or incomplete GDTF description.",
  "GDTF exceeds profile preview limits.",
  "Only a single DMX break is supported.",
  "Invalid or overlapping physical offsets.",
  "Several channels control the same visual attribute.",
  "No directly mapped dimmer or additive colour channels.",
  "GDTF geometry references require offset expansion.",
  "Unsupported grandMA2 XML structure or version.",
  "grandMA2 export exceeds preview limits.",
  "Missing grandMA2 fixture type name.",
  "Invalid grandMA2 channel offset.",
  "Overlapping grandMA2 channel offsets.",
  "Ambiguous grandMA2 channel mapping.",
  "Expected MVR 1.5 or 1.6.",
]);

function importError(cause: unknown) {
  const reason = typeof cause === "string" ? cause : cause instanceof Error ? cause.message : "";
  return safeImportErrors.has(reason)
    ? `Import failed: ${reason}`
    : "Could not read that file. Choose a supported MA2 XML, MVR, or GDTF file under 64 MiB.";
}

export function ShowImportPanel({ choose, onImport, onOpenPatch }: Props) {
  const [preview, setPreview] = useState<Show | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [universeMap, setUniverseMap] = useState<Map<number, string>>(new Map());
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [importedProfileOnly, setImportedProfileOnly] = useState(false);

  async function open() {
    setBusy(true);
    setError("");
    setMessage("");
    setImportedProfileOnly(false);
    try {
      const result = await choose();
      if (result) {
        setPreview(result);
        setSelected(new Set());
        setUniverseMap(new Map(result.fixtures.flatMap(fixture =>
          fixture.universe > 0 ? [[fixture.universe, ""] as const] : []
        )));
      } else {
        setMessage("File selection cancelled.");
      }
    } catch (cause) {
      setError(importError(cause));
    } finally {
      setBusy(false);
    }
  }

  function apply() {
    if (!preview) return;
    try {
      const mapped: Show = {
        ...preview,
        fixtures: preview.fixtures.map(fixture => ({
          ...fixture,
          universe: Number(universeMap.get(fixture.universe)) || fixture.universe,
        })),
      };
      const result = onImport(mapped, selected);
      setPreview(null);
      const profileOnly = result.profileCount > 0 && result.fixtureCount === 0;
      setImportedProfileOnly(profileOnly);
      const success = profileOnly
        ? `Imported ${result.profileCount} fixture type(s). Open Fixture patch, select the imported profile and mode, then enter the universe and address to add a fixture.`
        : `Imported ${result.profileCount} fixture type(s) and ${result.fixtureCount} patched fixture(s).`;
      setMessage(success + (result.warnings.length ? ` ${result.warnings.length} item(s) need review. ${result.warnings[0]}` : ""));
      setError("");
    } catch {
      setError("The show data could not be added. The session patch was left unchanged.");
    }
  }

  return (
    <section className="node-import show-import" aria-label="Show file import">
      <h2>Show file import</h2>
      <p>Preview and import grandMA2 XML patches, MVR 1.5/1.6, and GDTF 1.1/1.2 fixture types.
        Save the project to keep imported fixture profiles and applied patch. Import does not change the console or hardware.</p>
      {!preview ? (
        <div className="import-actions">
          <button type="button" disabled={busy} onClick={open}>Choose MA2 XML, MVR, or GDTF</button>
        </div>
      ) : (
        <div>
          <h3>Import preview</h3>
          {preview.profiles.length > 0 && preview.fixtures.length === 0 && <p>This file contains fixture profiles, not patched instances. Import the profiles first, then choose a universe and address in Fixture patch.</p>}
          <p>{preview.profiles.length} fixture type mode(s) · {preview.fixtures.length} fixture(s)</p>
          {preview.warnings.map((warning, index) =>
            <p className="warning" key={index}>{warning}</p>
          )}
          {preview.fixtures.some(fixture => fixture.universe > 0) &&
            <p>Source universes are not assumed to be sACN. Map each patched source universe to an sACN universe before selecting its fixtures.</p>}
          {preview.profiles.length > 0 && (
            <>
              <h4>Fixture types</h4>
              <ul className="node-list">
                {preview.profiles.map((profile, index) => (
                  <li key={`${profile.key}:${profile.mode}:${index}`}>
                    <strong>{profile.name}</strong> · {profile.mode || "Default"} · {profile.footprint} slots
                    <p>{Object.entries(profile.channels).map(([attribute, offset]) =>
                      `${attribute} ${offset}`).join(" · ") || "No visual channels mapped"}</p>
                  </li>
                ))}
              </ul>
            </>
          )}
          {preview.fixtures.length > 0 && (
            <>
              <h4>Patch fixtures</h4>
              <ul className="node-list">
                {preview.fixtures.map((fixture, index) => {
                  const mappedUniverse = Number(universeMap.get(fixture.universe));
                  const hasMapping = Number.isInteger(mappedUniverse) && mappedUniverse >= 1 && mappedUniverse <= maxUniverse;
                  const patched = fixture.universe > 0 && fixture.address > 0;
                  return (
                    <li key={`${fixture.key}:${index}`}>
                      <label>
                        <input type="checkbox" disabled={!patched || !hasMapping} checked={selected.has(index)}
                          onChange={event => {
                            const next = new Set(selected);
                            if (event.target.checked) next.add(index);
                            else next.delete(index);
                            setSelected(next);
                          }} />
                        <strong>{fixture.name || "Unnamed fixture"}</strong>
                        {patched ? ` · Source U${fixture.universe}.${fixture.address}` : " · Unpatched; preview only"}
                      </label>
                      {patched && (
                        <label>
                          Map source U{fixture.universe} to sACN for {fixture.name || `fixture ${index + 1}`}
                          <input type="number" inputMode="numeric" min={1} max={maxUniverse}
                            aria-label={`sACN universe for ${fixture.name || `fixture ${index + 1}`}`}
                            value={universeMap.get(fixture.universe) ?? ""}
                            onChange={event => {
                              const next = new Map(universeMap);
                              next.set(fixture.universe, event.target.value);
                              setUniverseMap(next);
                              const value = Number(event.target.value);
                              if (!Number.isInteger(value) || value < 1 || value > maxUniverse) {
                                setSelected(current => new Set([...current].filter(selectedIndex =>
                                  preview.fixtures[selectedIndex]?.universe !== fixture.universe
                                )));
                              }
                            }} />
                        </label>
                      )}
                      <p>Type {fixture.profile || "unresolved"}{fixture.mode && ` · Mode ${fixture.mode}`}</p>
                    </li>
                  );
                })}
              </ul>
            </>
          )}
          {preview.profiles.length === 0 && preview.fixtures.length === 0 &&
            <p>No importable fixture types or patch fixtures were found.</p>}
          <div className="import-actions">
            {preview.fixtures.some(fixture => fixture.universe > 0 && fixture.address > 0) && (
              <button type="button" className="secondary" onClick={() => setSelected(new Set(
                preview.fixtures.flatMap((fixture, index) => {
                  const mapped = Number(universeMap.get(fixture.universe));
                  return fixture.universe > 0 && fixture.address > 0 &&
                    Number.isInteger(mapped) && mapped >= 1 && mapped <= maxUniverse ? [index] : [];
                })
              ))}>Select all mapped fixtures</button>
            )}
            <button type="button" disabled={!preview.profiles.length && !selected.size} onClick={apply}>
              {preview.fixtures.length === 0 ? `Import fixture types (${preview.profiles.length})` : `Import fixture types and selected fixtures (${selected.size})`}
            </button>
            <button type="button" className="secondary" onClick={() => {
              setPreview(null);
              setMessage("Preview cancelled.");
            }}>Cancel preview</button>
          </div>
        </div>
      )}
      {busy && <p role="status">Reading show file…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {importedProfileOnly && onOpenPatch && <button type="button" onClick={onOpenPatch}>Open fixture patch</button>}
    </section>
  );
}
