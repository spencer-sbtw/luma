import { useEffect, useState } from "react";
import type { Workspace } from "../domain/workspace";
import { chooseDmxlan, chooseShow, input } from "../shared/ipc";
import { ImportPanel } from "../features/imports/ImportPanel";
import { Desk } from "./Desk";
import { Releases } from "../features/releases/Releases";
import { version } from "../../package.json";
import "./app.css";

type Loader = () => Promise<Workspace>;
type State = { status: "loading" | "failed" } | { status: "ready"; workspace: Workspace };

export function App({ load }: { load: Loader }) {
  const [state, setState] = useState<State>({ status: "loading" });
  const [attempt, setAttempt] = useState(0);

  useEffect(() => {
    let active = true;
    async function open() {
      try {
        const workspace = await load();
        if (active) setState({ status: "ready", workspace });
      } catch {
        if (active) setState({ status: "failed" });
      }
    }
    void open();
    return () => { active = false; };
  }, [load, attempt]);

  if (state.status === "ready") {
    return (
      <Desk input={input} title={state.workspace.project.name} chooseShow={chooseShow}
        inventory={<Inventory nodes={state.workspace.nodes} />} releases={<Releases version={version} />}>
        <ImportPanel choose={chooseDmxlan} />
      </Desk>
    );
  }

  return (
    <>
      <header>
        <strong className="brand">Luma</strong>
        <span className="badge">Offline</span>
      </header>
      <main>
        <div className="eyebrow">Simulation workspace</div>
        <h1>Offline project</h1>
        {state.status === "loading" && <p role="status">Loading workspace…</p>}
        {state.status === "failed" && (
          <section>
            <p role="alert">Couldn’t load the simulation. Check that the Luma desktop app is running.</p>
            <button type="button" onClick={() => {
              setState({ status: "loading" });
              setAttempt(value => value + 1);
            }}>Try again</button>
          </section>
        )}
      </main>
    </>
  );
}

function Inventory({ nodes }: Pick<Workspace, "nodes">) {
  return (
    <section aria-labelledby="inventory">
      <h2 id="inventory">Simulated nodes <span>{nodes.length}</span></h2>
      <p>Read only. No network discovery or lighting output.</p>
      {nodes.length === 0 ? (
        <p role="status">This simulation has no nodes.</p>
      ) : (
        <table aria-labelledby="inventory">
          <thead><tr><th scope="col">Node</th><th scope="col">Ports</th></tr></thead>
          <tbody>
            {nodes.map(node => (
              <tr key={node.id}>
                <th scope="row">{node.name}<code>{node.id}</code></th>
                <td>{node.ports}</td>
              </tr>
            ))}
          </tbody>
        </table>
      )}
    </section>
  );
}
