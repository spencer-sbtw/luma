import { useState } from "react";
import { automaticMa2Mapping, chosenMode, embeddedMode, fixtureTypeKey, importedProfileId, importMode, modeImportRelation, importShow, type FixtureMapping, type FixtureMappings, type ProfileBatch, type Show } from "../../domain/show";
import { maxUniverse, profiles, type Profile } from "../../domain/fixtures";
import { OflPanel } from "./OflPanel";
import "./imports.css";

type Props = {
  choose: () => Promise<Show | null>;
  chooseProfiles?: () => Promise<ProfileBatch | null>;
  onOpenPatch?: () => void;
  library?: readonly Profile[];
  onImport: (show: Show, selectedFixtures: ReadonlySet<number>, mappings?: FixtureMappings) => {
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
  "Invalid grandMA2 module index.",
  "Invalid grandMA2 instance index.",
  "Unknown grandMA2 instance module.",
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

export function ShowImportPanel({ choose, chooseProfiles, onImport, onOpenPatch, library = profiles }: Props) {
  const [preview, setPreview] = useState<Show | null>(null);
  const [selected, setSelected] = useState<Set<number>>(new Set());
  const [universeMap, setUniverseMap] = useState<Map<number, string>>(new Map());
  const [mappings, setMappings] = useState<Map<string, FixtureMapping>>(new Map());
  const [browseGroup, setBrowseGroup] = useState<string | null>(null);
  const [busy, setBusy] = useState(false);
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const [importedProfileOnly, setImportedProfileOnly] = useState(false);
  const [batchReport, setBatchReport] = useState<ProfileBatch["files"]>([]);
  const [batchWarnings, setBatchWarnings] = useState<string[]>([]);

  async function open() {
    setBusy(true);
    setError("");
    setMessage("");
    setImportedProfileOnly(false);
    try {
      const result = await choose();
      if (result) {
        setPreview(result);
        setBatchReport([]);
        setBatchWarnings([]);
        setSelected(new Set());
        setMappings(new Map());
        setBrowseGroup(null);
        setUniverseMap(new Map(result.fixtures.flatMap(fixture =>
          fixture.universe > 0 && fixture.address > 0 ? [[fixture.universe, ""] as const] : []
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

  async function openProfiles() {
    if (!chooseProfiles || busy) return;
    setBusy(true);
    setError("");
    setMessage("");
    setImportedProfileOnly(false);
    try {
      const batch = await chooseProfiles();
      if (!batch) { setMessage("File selection cancelled."); return; }
      setBatchReport(batch.files);
      const current = preview ?? { profiles: [], fixtures: [], warnings: [] };
      const next = [...current.profiles];
      const notices: string[] = [];
      const staged = importShow({ ...current, fixtures: [] }, [], library).profiles;
      const definitions = new Map(staged.map(profile => [profile.id, new Map(profile.modes.map(mode => [mode.id, mode]))]));
      let totalModes = staged.reduce((count, profile) => count + profile.modes.length, 0);
      for (const raw of batch.profiles) {
        const id = importedProfileId(raw);
        const modeId = raw.mode || "default";
        const modes = definitions.get(id) ?? new Map();
        const previous = modes.get(modeId);
        const label = `${raw.name} / ${raw.mode || "Default"}`;
        const incoming = importMode(raw);
        if (previous) {
          const relation = modeImportRelation(previous, incoming);
          notices.push(`${label}: ${relation === "same" ? "already available" : relation === "enrich" ? "additional verified visual mappings" : "conflicts with an existing mode; original kept"}.`);
          if (relation === "conflict") continue;
          const stagedIndex = next.findIndex(item => item.key === raw.key && (item.mode || "default") === modeId);
          if (stagedIndex >= 0) {
            if (relation === "enrich") {
              next[stagedIndex] = raw;
              modes.set(modeId, incoming);
            }
            continue;
          }
          if (relation === "enrich") modes.set(modeId, incoming);
        } else {
          if (totalModes >= 512 || definitions.size >= 512 && !definitions.has(id)) {
            notices.push(`${label}: project fixture-mode limit reached.`);
            continue;
          }
          modes.set(modeId, incoming);
          definitions.set(id, modes);
          totalModes++;
        }
        if (next.length >= 512) { notices.push("The 512-mode preview limit was reached."); break; }
        next.push(raw);
      }
      setBatchWarnings(notices);
      if (next.length > 0 || preview) {
        setPreview({ ...current, profiles: next });
        setMessage(`Added ${next.length - current.profiles.length} fixture mode definition(s) to the preview. Review before importing.`);
      } else setMessage("No supported fixture modes were added. Review the file results below.");
    } catch {
      setError("Could not read the selected fixture type files. The current preview was kept.");
    } finally { setBusy(false); }
  }

  const groups = new Map<string, { fixture: Show["fixtures"][number]; count: number; span: number }>();
  for (const fixture of preview?.fixtures ?? []) {
    if (!fixture.universe || !fixture.address || (!fixture.profile.startsWith("ma2:") && !mappings.has(fixtureTypeKey(fixture)) && fixture.patchSpan === undefined && preview && embeddedMode(preview, fixture))) continue;
    const key = fixtureTypeKey(fixture);
    const previous = groups.get(key);
    groups.set(key, { fixture, count: (previous?.count ?? 0) + 1,
      span: Math.max(previous?.span ?? 1, fixture.patchSpan ?? 1) });
  }

  const choices = new Map<string, FixtureMapping>();
  const availableLibrary = preview?.profiles.length
    ? importShow({ profiles: preview.profiles, fixtures: [], warnings: [] }, [], library).profiles
    : library;
  const automaticMappings = new Map<string, FixtureMapping>();
  if (preview) for (const [key, group] of groups) {
    const match = automaticMa2Mapping(preview, { ...group.fixture, patchSpan: group.span }, availableLibrary);
    if (match) automaticMappings.set(key, match);
  }
  const resolvedMappings = new Map([...automaticMappings, ...mappings]);
  for (const profile of availableLibrary) {
    for (const mode of profile.modes) choices.set(JSON.stringify([profile.id, mode.id]), { profile, modeId: mode.id });
  }
  // A catalogue mode selected for one type may be reused for another.
  for (const mapping of mappings.values()) {
    const key = JSON.stringify([mapping.profile.id, mapping.modeId]);
    if (!choices.has(key)) choices.set(key, mapping);
  }

  function setMapping(key: string, mapping?: FixtureMapping) {
    setMappings(current => {
      const next = new Map(current);
      if (mapping) next.set(key, mapping);
      else next.delete(key);
      return next;
    });
    setSelected(current => new Set([...current].filter(index =>
      preview && fixtureTypeKey(preview.fixtures[index]!) !== key
    )));
  }

  function mapUniverse(source: number, value: string) {
    setUniverseMap(current => new Map(current).set(source, value));
    const mapped = Number(value);
    if (!Number.isInteger(mapped) || mapped < 1 || mapped > maxUniverse) {
      setSelected(current => new Set([...current].filter(index => preview?.fixtures[index]?.universe !== source)));
    }
  }

  function canImport(fixture: Show["fixtures"][number]) {
    if (!preview || fixture.universe < 1 || fixture.address < 1 || fixture.address > 512) return false;
    const mapped = Number(universeMap.get(fixture.universe));
    const mode = chosenMode(preview, fixture, resolvedMappings, availableLibrary);
    return Number.isInteger(mapped) && mapped >= 1 && mapped <= maxUniverse &&
      !!mode && mode.footprint >= (fixture.patchSpan ?? 1) && fixture.address + mode.footprint - 1 <= 512;
  }
  const eligible = preview?.fixtures.flatMap((fixture, index) => canImport(fixture) ? [index] : []) ?? [];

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
      const confirmed = new Set([...selected].filter(index => canImport(preview.fixtures[index]!)));
      const result = mappings.size ? onImport(mapped, confirmed, mappings) : onImport(mapped, confirmed);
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
      {batchReport.length > 0 && <details>
        <summary>Fixture file results ({batchReport.filter(file => file.accepted > 0).length}/{batchReport.length} accepted; {batchReport.filter(file => file.accepted === 0).length} need review)</summary>
        <ul className="node-list">{batchReport.map((file, index) => <li key={index}>
          <strong>{file.name}</strong> · {file.accepted} supported mode(s)
          {file.messages.map((message, i) => <p className="warning" key={i}>{message}</p>)}
        </li>)}</ul>
        {batchWarnings.map((warning, index) => <p className="warning" key={index}>{warning}</p>)}
      </details>}
      {!preview ? (
        <div className="import-actions">
          <button type="button" disabled={busy} onClick={open}>Choose MA2 XML, MVR, or GDTF</button>
          {chooseProfiles && <button type="button" disabled={busy} onClick={openProfiles}>Choose fixture type files (bulk)</button>}
        </div>
      ) : (
        <div>
          <h3>Import preview</h3>
          {chooseProfiles && <div className="import-actions">
            <button type="button" disabled={busy} onClick={openProfiles}>Choose fixture type files (bulk)</button>
          </div>}
          {preview.profiles.length > 0 && preview.fixtures.length === 0 && <p>This file contains fixture profiles, not patched instances. Import the profiles first, then choose a universe and address in Fixture patch.</p>}
          {preview.profiles.length === 0 && preview.fixtures.length > 0 && <p>This is a patch-only export, not a fixture profile file. Match its fixture types to library modes below; no channel layout is inferred.</p>}
          <p>{preview.profiles.length} fixture type mode(s) · {preview.fixtures.length} fixture(s)</p>
          {preview.warnings.map((warning, index) =>
            <p className="warning" key={index}>{warning}</p>
          )}
          {universeMap.size > 0 && <>
            <h4>Universe mapping</h4>
            <p>Map each source universe to sACN. If your console uses the same numbering, confirm that with one click.</p>
            <button type="button" className="secondary" onClick={() => {
              setUniverseMap(new Map([...universeMap.keys()].map(source => [source, source <= maxUniverse ? String(source) : ""])));
            }}>Use source universe numbers</button>
            <div className="universe-mapping">
              {[...universeMap.keys()].sort((a, b) => a - b).map(source => <label key={source}>
                Source U{source} to sACN
                <input type="number" inputMode="numeric" min={1} max={maxUniverse}
                  aria-label={`sACN universe for source U${source}`} value={universeMap.get(source) ?? ""}
                  onChange={event => mapUniverse(source, event.target.value)} />
              </label>)}
            </div>
          </>}
          {groups.size > 0 && <>
            <h4>Fixture type mapping</h4>
            <p>Imported MA2 models and modes are matched automatically when the name and footprint agree.
              Review or override each match; ambiguous types remain unmapped.</p>
            <p>{[...groups.keys()].filter(key => resolvedMappings.has(key)).length} of {groups.size} source types mapped
              ({[...automaticMappings.keys()].filter(key => !mappings.has(key)).length} automatic).</p>
            <div className="fixture-mappings">
              {[...groups].map(([key, group]) => {
                const title = (group.fixture.typeNumber === undefined ? "" : `#${group.fixture.typeNumber} `) +
                  (group.fixture.profile.replace(/^ma2:/, "") || "Unknown type") +
                  (group.fixture.mode ? ` / ${group.fixture.mode}` : "");
                const mapping = resolvedMappings.get(key);
                const selectedMode = mapping?.profile.modes.find(mode => mode.id === mapping.modeId);
                const value = mapping ? JSON.stringify([mapping.profile.id, mapping.modeId]) : "";
                return <div className="fixture-mapping" key={key}>
                  <strong>{title}</strong> <span>({group.count} fixtures{group.span > 1 ? `, minimum span ${group.span} slots` : ""})</span>
                  {automaticMappings.has(key) && !mappings.has(key) && <p>Automatically matched from imported MA2 profiles.</p>}
                  <label>Fixture mode for {title}
                    <select value={value} aria-label={`Fixture mode for ${title}`} onChange={event => setMapping(key, choices.get(event.target.value))}>
                      <option value="">{automaticMappings.has(key) ? "Reset to automatic match" : "Unmapped - choose a library mode"}</option>
                      {[...choices].map(([id, item]) => {
                        const mode = item.profile.modes.find(mode => mode.id === item.modeId)!;
                        return <option key={id} value={id} disabled={mode.footprint < group.span}>
                          {item.profile.name} / {mode.name} ({mode.footprint} slots)
                        </option>;
                      })}
                    </select>
                  </label>
                  <button className="secondary" type="button" onClick={() => setBrowseGroup(browseGroup === key ? null : key)}>
                    {browseGroup === key ? "Close catalogue" : "Browse Open Fixture Library"}
                  </button>
                  {selectedMode && selectedMode.footprint < group.span && <p className="warning">This mode is too short to cover every subfixture start.</p>}
                  {browseGroup === key && <OflPanel actionLabel="Use mode for this type" addProfile={profile => {
                    const first = profile.modes[0];
                    if (!first) return "Choose a mode first.";
                    const mapping = choices.get(JSON.stringify([profile.id, first.id])) ?? { profile, modeId: first.id };
                    const mode = mapping.profile.modes.find(item => item.id === mapping.modeId);
                    if (!mode || mode.footprint < group.span) return `Choose a whole-fixture mode covering at least ${group.span} slots.`;
                    setMapping(key, mapping);
                    setBrowseGroup(null);
                    return "Mode selected.";
                  }} />}
                </div>;
              })}
            </div>
          </>}
          {preview.profiles.length > 0 && (
            <>
              <h4>Fixture types</h4>
              <ul className="node-list">
                {preview.profiles.map((profile, index) => (
                  <li key={`${profile.key}:${profile.mode}:${index}`}>
                    <strong>{profile.name}</strong> · {profile.mode || "Default"} · {profile.footprint} slots
                    {!!profile.pixels?.length && <p>{profile.pixels.length} independently mapped pixel cell(s)</p>}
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
                  const patched = fixture.universe > 0 && fixture.address > 0;
                  const mode = chosenMode(preview, fixture, resolvedMappings, availableLibrary);
                  return (
                    <li key={`${fixture.key}:${index}`}>
                      <label>
                        <input type="checkbox" disabled={!canImport(fixture)} checked={selected.has(index)}
                          onChange={event => {
                            const next = new Set(selected);
                            if (event.target.checked) next.add(index);
                            else next.delete(index);
                            setSelected(next);
                          }} />
                        <strong>{fixture.name || "Unnamed fixture"}</strong>
                        {patched ? ` · Source U${fixture.universe}.${fixture.address}` : " · Unpatched; preview only"}
                      </label>
                      {patched && <p>{mode ? `Mode: ${mode.name || "Default"} (${mode.footprint} slots)` : "Choose a fixture mode above."}
                        {fixture.patchSpan !== undefined && ` · Subfixture starts span at least ${fixture.patchSpan} slots`}
                        {mode && (mode.footprint < (fixture.patchSpan ?? 1) || fixture.address + mode.footprint - 1 > 512)
                          && " · Mode does not fit this patch."}
                      </p>}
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
              <button type="button" className="secondary" disabled={!eligible.length}
                onClick={() => setSelected(new Set(eligible))}>Select all mapped fixtures ({eligible.length})</button>
            )}
            <button type="button" disabled={busy || !preview.profiles.length && !selected.size} onClick={apply}>
              {preview.fixtures.length === 0 ? `Import fixture types (${preview.profiles.length})` : `Import fixture types and selected fixtures (${selected.size})`}
            </button>
            <button type="button" className="secondary" disabled={busy} onClick={() => {
              setPreview(null);
              setBatchReport([]);
              setBatchWarnings([]);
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
