import { useEffect, useId, useRef, useState } from "react";
import {
  maxUniverse, modeFor, newFixture, nextPosition, profiles as defaults, validateFixture, type Fixture,
} from "../../domain/fixtures";
import "./patch.css";

type Props = {
  library?: typeof defaults;
  fixtures: readonly Fixture[];
  selectedId: string | null;
  onSelect: (id: string | null) => void;
  onChange: (fixtures: Fixture[]) => void;
  onDraftCount?: (count: number) => void;
};

export function PatchEditor({ fixtures, selectedId, onSelect, onChange, onDraftCount, library: profiles = defaults }: Props) {
  const title = useId();
  const selector = useRef<HTMLSelectElement>(null);
  const [next, setNext] = useState(() => newFixture(fixtures, profiles));
  const [drafts, setDrafts] = useState(new Map<string, Fixture>());
  useEffect(() => { onDraftCount?.(drafts.size); }, [drafts.size, onDraftCount]);
  const selected = fixtures.find(item => item.id === selectedId);
  const base = selected ?? next;
  const draft = drafts.get(base.id) ?? base;
  const profile = profiles.find(item => item.id === draft.profileId);
  const mode = modeFor(draft, profiles);
  // The plot may move a fixture while its patch is being edited.
  const candidate = { ...draft, name: draft.name.trim(), x: base.x, y: base.y, hiddenFromPlot: base.hiddenFromPlot, markerSize: base.markerSize };
  const issues = validateFixture(candidate, fixtures, profiles);

  function update(changes: Partial<Fixture>) {
    setDrafts(new Map(drafts).set(base.id, { ...draft, ...changes }));
  }

  function reset() {
    const remaining = new Map(drafts);
    remaining.delete(base.id);
    setDrafts(remaining);
  }

  function apply() {
    if (issues.length) return;
    const edited = selected
      ? fixtures.map(item => item.id === selected.id ? candidate : item)
      : [...fixtures, { ...candidate, ...nextPosition(fixtures) }];
    onChange(edited);
    reset();
    if (!selected || !drafts.has(next.id)) setNext(newFixture(edited, profiles));
    onSelect(candidate.id);
    selector.current?.focus();
  }

  function remove() {
    const remaining = fixtures.filter(item => item.id !== selected?.id);
    onChange(remaining);
    reset();
    if (!drafts.has(next.id)) setNext(newFixture(remaining, profiles));
    onSelect(null);
    selector.current?.focus();
  }

  return (
    <section className="patch-editor" aria-labelledby={title}>
      <div className="patch-actions">
        <h2 id={title}>Fixture patch <span>{fixtures.length}</span></h2>
        {selected && <button type="button" className="secondary"
          onClick={() => { onSelect(null); selector.current?.focus(); }}>+ New</button>}
      </div>
      <label>Fixture
        <select ref={selector} value={selected?.id ?? ""}
          onChange={event => onSelect(event.target.value || null)}>
          <option value="">+ New fixture{drafts.has(next.id) && " • draft"}</option>
          {fixtures.map(item => (
            <option key={item.id} value={item.id}>
              {item.name} · {item.universe}.{item.address}{drafts.has(item.id) && " • draft"}
            </option>
          ))}
        </select>
      </label>
      <form noValidate onSubmit={event => { event.preventDefault(); apply(); }}>
        <label>Fixture name
          <input required maxLength={128} value={draft.name} onChange={e => update({ name: e.target.value })} />
        </label>
        <label>Profile
          <select value={draft.profileId} onChange={event => {
            const profileId = event.target.value;
            const first = profiles.find(item => item.id === profileId)?.modes[0];
            update({ profileId, modeId: first?.id ?? "" });
          }}>
            {!profile && <option value={draft.profileId} disabled>Missing profile</option>}
            {profiles.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <label>Mode
          <select disabled={!profile} value={draft.modeId}
            onChange={e => update({ modeId: e.target.value })}>
            {!mode && <option value={draft.modeId} disabled>Missing mode</option>}
            {profile?.modes.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
          </select>
        </label>
        <div className="patch-address">
          <label>sACN universe
            <input type="number" required inputMode="numeric" min={1} max={maxUniverse}
              value={draft.universe || ""} onChange={e => update({ universe: Number(e.target.value) })} />
          </label>
          <label>DMX address
            <input type="number" required inputMode="numeric" min={1} max={512}
              value={draft.address || ""} onChange={e => update({ address: Number(e.target.value) })} />
          </label>
        </div>
        <fieldset className="patch-plot-options">
          <legend>Plot appearance</legend>
          <label>Rotation (degrees)
            <input type="number" min={0} max={359} step={1}
              value={draft.rotationDeg ?? 0} onChange={e => update({ rotationDeg: Number(e.target.value) })} />
          </label>
          <label><input type="checkbox" checked={draft.panInvert ?? false}
            onChange={e => update({ panInvert: e.target.checked })} /> Invert pan</label>
          <label><input type="checkbox" checked={draft.tiltInvert ?? false}
            onChange={e => update({ tiltInvert: e.target.checked })} /> Invert tilt</label>
          <small>Display only; does not change DMX output.</small>
        </fieldset>
        {mode && <div className="patch-map">
          <strong>Footprint · {mode.footprint} {mode.footprint === 1 ? "slot" : "slots"}</strong>
          {Object.entries(mode.channels).map(([attribute, channel]) =>
            <span key={attribute}>{channel} {attribute}</span>)}
        </div>}
        {issues.length > 0 && <div role="alert">{issues.join(" ")}</div>}
        <div className="patch-actions">
          <button type="submit" disabled={issues.length > 0 || (!!selected && draft === base)}>
            {selected ? "Apply changes" : "Add fixture"}
          </button>
          {draft !== base && <button type="button" className="secondary" onClick={reset}>Discard</button>}
          {selected && draft === base &&
            <RemoveFixture key={selected.id} name={selected.name} remove={remove} />}
        </div>
      </form>
    </section>
  );
}

function RemoveFixture({ name, remove }: { name: string; remove: () => void }) {
  const [confirm, setConfirm] = useState(false);
  return confirm ? (
    <div className="patch-actions">
      <strong>Remove {name} from the patch and plot?</strong>
      <button type="button" className="danger" onClick={remove}>Confirm removal</button>
      <button type="button" className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
    </div>
  ) : <button type="button" className="danger" onClick={() => setConfirm(true)}>Remove</button>;
}
