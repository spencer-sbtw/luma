import { useEffect, useMemo, useRef, useState } from "react";
import type { Node, Preview } from "../../domain/dmxlan";
import { entityId } from "../../domain/fixtures";
import { conflicts, maxOfflineNodes, mergeNodes, NodeImportError, type OfflineNode } from "../../domain/offlineNodes";
import { describePort } from "../../domain/portBinding";
import "./imports.css";

type Props = {
  choose: () => Promise<Preview | null>;
  onInventoryChange?: (nodes: OfflineNode[]) => void;
  projectInventory?: OfflineNode[];
  commit?: (nodes: OfflineNode[]) => string | undefined | Promise<string | undefined>;
};

export function ImportPanel({ choose, onInventoryChange, projectInventory, commit }: Props) {
  const [local, setInventory] = useState<OfflineNode[]>([]);
  const inventory = projectInventory ?? local;
  const [previous, setPrevious] = useState<OfflineNode[] | null>(null);
  const [preview, setPreview] = useState<Preview | null>(null);
  const [busy, setBusy] = useState(false);
  const [committing, setCommitting] = useState(false);
  const pending = useRef(false);
  const mounted = useRef(true);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);

  function commitInventory(next: OfflineNode[], success: () => void) {
    if (pending.current) return;
    const finish = (problem?: string) => {
      if (!mounted.current) return;
      if (problem) setError(problem);
      else success();
    };
    try {
      const result = commit?.(next);
      if (result instanceof Promise) {
        pending.current = true;
        setCommitting(true);
        void result.then(finish, () => finish("Node change cancelled or unavailable.")).finally(() => {
          pending.current = false;
          if (mounted.current) setCommitting(false);
        });
      } else finish(result);
    } catch { finish("Node change unavailable. The inventory was kept."); }
  }
  const [message, setMessage] = useState("");
  const [error, setError] = useState("");
  const firstAdded = useRef<HTMLLIElement>(null);
  useEffect(() => {
    firstAdded.current?.focus();
  }, [inventory]);

  async function open() {
    setBusy(true);
    setError("");
    setMessage("");
    try {
      const result = await choose();
      if (result) setPreview(result);
      else setMessage("File selection cancelled.");
    } catch {
      setError("Could not open the file. Check access and choose a UTF-8 dmXLAN XML 4.0 .dxl file up to 2 MiB.");
    } finally {
      setBusy(false);
    }
  }

  function add(selected: ReadonlySet<number>) {
    if (!preview) return;
    let updated: OfflineNode[];
    try {
      updated = mergeNodes(inventory, preview.nodes, selected, entityId);
    } catch (cause) {
      setError(cause instanceof NodeImportError ? cause.message : "No nodes added. Retry the selection or reopen the file.");
      return;
    }
    commitInventory(updated, () => {
      setPrevious(inventory);
      setInventory(updated);
      setPreview(null);
      setMessage(`Added ${selected.size} to the offline inventory. ${updated.length} total in this import list.`);
      setError("");
      onInventoryChange?.(updated);
    });
  }

  return (
    <section className="node-import" aria-label="Offline nodes">
      <h2>Offline nodes <span>{inventory.length}</span></h2>
      <p>Import a UTF-8 dmXLAN XML 4.0 .dxl file up to 2 MiB. Node settings are added to the project. Save the project to keep reviewed node settings, addresses and positions. Raw source details are only shown in the import review.
        No settings are sent to hardware.</p>
      {preview ? (
        <Review preview={preview} inventory={inventory} add={add} pending={committing}
          cancel={() => { setPreview(null); setError(""); setMessage("Preview cancelled."); }} />
      ) : (
        <div className="import-actions">
          <button type="button" disabled={busy || committing} onClick={open}>Choose dmXLAN file</button>
          {previous && <button type="button" className="secondary" disabled={busy || committing} onClick={() => {
            const restored = inventory.filter(n => previous.some(item => item.id === n.id));
            commitInventory(restored, () => {
              setInventory(restored);
              onInventoryChange?.(restored);
              setPrevious(null);
              setError("");
              setMessage("Last import undone.");
            });
          }}>Undo last import</button>}
        </div>
      )}
      {busy && <p role="status">Opening file…</p>}
      {error && <p role="alert">{error}</p>}
      {message && <p role="status">{message}</p>}
      {inventory.length > 0 && (
        <ul className="node-list" aria-label="Imported nodes">
          {inventory.map((node, index) => (
            <li key={node.id} tabIndex={-1} ref={index === previous?.length ? firstAdded : null}>
              <strong>{node.name}</strong> · {node.ip}
              <NodeDetails node={node} />
            </li>
          ))}
        </ul>
      )}
    </section>
  );
}

type ReviewProps = {
  preview: Preview;
  inventory: OfflineNode[];
  add: (selected: ReadonlySet<number>) => void;
  cancel: () => void; pending: boolean;
};

function Review({ preview, inventory, add, cancel, pending }: ReviewProps) {
  const [selected, setSelected] = useState(new Set<number>());
  const blocked = useMemo(() => conflicts(preview.nodes, inventory), [preview, inventory]);
  const eligible = blocked.flatMap((errors, index) => errors.length ? [] : [index]);
  const allSelected = selected.size === eligible.length && selected.size > 0;
  const available = maxOfflineNodes - inventory.length;
  const overLimit = selected.size > available;
  return (
    <div>
      <h3>Import preview</h3>
      {preview.warnings.map((warning, i) => <p key={i} className="warning">{warning}</p>)}
      {preview.nodes.length === 0 ? <p>No nodes found in this file.</p> : (
        <>
          <p>{preview.nodes.length} found · {blocked.length - eligible.length} blocked.
            {" "}Select nodes to add. Existing nodes stay unchanged. Unsupported port settings are shown as raw values.</p>
          <button type="button" className="secondary" disabled={pending || !eligible.length}
            onClick={() => setSelected(new Set(allSelected ? [] : eligible))}>
            {allSelected ? "Clear selection" : "Select all eligible"}
          </button>
          <ul className="node-list" aria-label="Preview nodes">
            {preview.nodes.map((node, index) => {
              const errors = blocked[index]!;
              return (
                <li key={index}>
                  <label>
                    <input type="checkbox" disabled={pending || !!errors.length} checked={selected.has(index)}
                      onChange={event => {
                        const next = new Set(selected);
                        if (event.target.checked) next.add(index);
                        else next.delete(index);
                        setSelected(next);
                      }} />
                    <strong>{node.name || "Unnamed node"}</strong> · {node.ip || "Missing IP"}
                  </label>
                  {!!errors.length && <p className="conflict">Conflict · {errors.join(" ")}</p>}
                  <NodeDetails node={node} />
                </li>
              );
            })}
          </ul>
        </>
      )}
      {overLimit && <p role="alert">Only {available} more nodes fit in this project.</p>}
      {!selected.size && eligible.length > 0 && <p>Select a checkbox or choose “Select all eligible” to enable Add.</p>}
      {preview.nodes.length > 0 && !eligible.length && <p>All rows have conflicts. Check the names, addresses and port numbers above.</p>}
      <div className="import-actions">
        <button type="button" disabled={pending || !selected.size || overLimit} onClick={() => add(selected)}>
          Add selected ({selected.size})
        </button>
        <button type="button" className="secondary" disabled={pending} onClick={cancel}>Cancel preview</button>
      </div>
    </div>
  );
}

function NodeDetails({ node }: { node: Node }) {
  const [expanded, setExpanded] = useState(false);
  const ports = useMemo(() => node.ports.map(describePort), [node]);
  const supported = ports.filter(port => port.supported).length;
  const details = [
    ["Plan colour", node.planColor], ["Lock", node.lock],
    ["Node generation", node.nodeGeneration], ["Backlight", node.backlight],
  ].flatMap(([name, value]) => value === undefined ? [] : [`${name} ${value || "(empty)"}`]);
  return (
    <>
      <p>{node.model || "Unknown model"}{node.label && ` · Label ${node.label}`}
        {node.position && ` · Source position (${node.position.x}, ${node.position.y})`}</p>
      {details.length > 0 && <p>Source values (raw) · {details.join(" · ")}</p>}
      {node.issues.map((issue, index) => <p className="warning" key={index}>Unsupported · {issue}</p>)}
      {ports.length ? (
        <details onToggle={event => setExpanded(event.currentTarget.open)}>
          <summary>Primary port bindings only · {supported} supported · {ports.length - supported} unsupported · RDM raw</summary>
          {expanded && ports.map((port, index) => (
            <p key={index} className={port.supported ? "" : "warning"}>
              {port.supported ? "Supported" : "Unsupported"} · {port.summary} {port.reason}
            </p>
          ))}
        </details>
      ) : <p>No port data.</p>}
    </>
  );
}
