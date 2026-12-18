import { useState } from "react";
import { maxUniverse } from "../../domain/fixtures";
import { deviceV1Schema, type DeviceV1, type DevicePortV1 } from "../../domain/project";
import "../patch/patch.css";
import "./nodes.css";

type Props = {
  device: DeviceV1;
  draft?: DeviceV1;
  onDraft?: (value: DeviceV1 | null) => void;
  devices: readonly DeviceV1[];
  ip?: string;
  onApply: (device: DeviceV1) => void | boolean;
  onSelect: (id: string | null) => void;
  onNew: () => void;
  onRemove: () => void;
};

export function NodeEditor(props: Props) {
  return <NodeForm key={props.device.id} {...props} />;
}

function NodeForm({ device, draft: savedDraft, onDraft, devices, ip, onApply, onSelect, onNew, onRemove }: Props) {
  const [localDraft, setLocalDraft] = useState<DeviceV1 | null>(null);
  const draft = onDraft ? savedDraft : localDraft;
  const setDraft = onDraft ?? setLocalDraft;
  const [confirm, setConfirm] = useState(false);
  const current = draft ?? device;
  const parsed = deviceV1Schema.safeParse({ ...current, name: current.name.trim() });
  const problem = parsed.success ? null : parsed.error.issues[0];
  const invalidPort = typeof problem?.path[1] === "number" ? current.ports[problem.path[1]] : null;

  function update(changes: Partial<DeviceV1>) {
    setConfirm(false);
    setDraft({ ...current, ...changes });
  }

  function leave(action: () => void) {
    if (!draft || onDraft || window.confirm("Discard unapplied node edits?")) action();
  }

  function addPort() {
    const used = new Set(current.ports.map(port => port.number));
    let number = 1;
    while (used.has(number)) number++;
    update({ ports: [...current.ports, { number, direction: "unknown" }] });
  }

  return <section className="patch-editor node-editor" aria-label="Offline node">
    <div className="patch-actions">
      <h2>Node patch <span>{devices.length}</span></h2>
      <button type="button" className="secondary" onClick={() => leave(onNew)}>+ New</button>
    </div>
    <button type="button" className="secondary" onClick={() => leave(() => onSelect(null))}>
      Back to fixture patch
    </button>
    <label>Node
      <select value={device.id} onChange={event => leave(() => onSelect(event.target.value))}>
        {devices.map(item => <option key={item.id} value={item.id}>{item.name}</option>)}
      </select>
    </label>
    <p>{ip && <strong>{ip} · </strong>}Project only. Logical bindings do not confirm physical cables or change hardware.</p>
    <form noValidate onSubmit={event => {
      event.preventDefault();
      if (!draft || !parsed.success) return;
      if (onApply(parsed.data) !== false) setDraft(null);
    }}>
      <label>Node name
        <input required value={current.name} onChange={event => update({ name: event.target.value })} />
      </label>
      <label>Model
        <input value={current.model ?? ""} onChange={event => update({ model: event.target.value || undefined })} />
      </label>
      {current.ports.map(port => <Port key={port.number} port={port}
        change={next => update({ ports: current.ports.map(item => item === port ? next : item) })}
        remove={() => update({ ports: current.ports.filter(item => item !== port) })} />)}
      <button type="button" className="secondary" disabled={current.ports.length >= 64} onClick={addPort}>Add port</button>
      {problem && <div role="alert">{invalidPort
        ? `Port ${invalidPort.number} needs a whole number from ${invalidPort.binding?.kind === "artnet" ? "0 to 32767" : "1 to 63999"}.`
        : problem.path[0] === "name" ? "Enter a node name of 1 to 64 characters." : "Check the model length (1024 characters maximum)."}</div>}
      <div className="patch-actions">
        <button type="submit" disabled={!draft || !parsed.success}>Apply changes</button>
        {draft ? <button type="button" className="secondary" onClick={() => setDraft(null)}>Discard</button>
          : confirm ? <>
            <strong>Remove {device.name} and its logical links from this project?</strong>
            <button type="button" className="danger" onClick={onRemove}>Confirm removal</button>
            <button type="button" className="secondary" onClick={() => setConfirm(false)}>Cancel</button>
          </> : <button type="button" className="danger" onClick={() => setConfirm(true)}>Remove node</button>}
      </div>
    </form>
  </section>;
}

function Port({ port, change, remove }: {
  port: DevicePortV1;
  change: (next: DevicePortV1) => void;
  remove: () => void;
}) {
  const { number, direction, binding } = port;
  const art = binding?.kind === "artnet";
  const address = art ? binding.portAddress : binding?.universe;
  return <fieldset>
    <legend>Port {number}</legend>
    <div className="patch-address">
      <label>Direction
        <select value={direction} onChange={event => change({
          number, direction: event.target.value as DevicePortV1["direction"],
        })}>
          <option value="unknown">Unknown</option>
          <option value="input">Input</option>
          <option value="output">Output</option>
        </select>
      </label>
      {direction === "output" && <label>Protocol
        <select value={binding?.kind ?? ""} onChange={event => change({
          ...port, binding: event.target.value === "sacn" ? { kind: "sacn", universe: 1 }
            : event.target.value === "artnet" ? { kind: "artnet", portAddress: 0 } : undefined,
        })}>
          <option value="">Unbound</option>
          <option value="sacn">sACN</option>
          <option value="artnet">Art-Net</option>
        </select>
      </label>}
    </div>
    {binding && <label>{art ? "Art-Net Port-Address" : "sACN universe"}
      <input type="number" required min={art ? 0 : 1} max={art ? 32767 : maxUniverse}
        value={Number.isFinite(address) ? address : ""} onChange={event => {
          const value = event.target.valueAsNumber;
          change({ ...port, binding: art ? { kind: "artnet", portAddress: value } : { kind: "sacn", universe: value } });
        }} />
    </label>}
    <button type="button" className="secondary" onClick={remove}>Remove port {number}</button>
  </fieldset>;
}
