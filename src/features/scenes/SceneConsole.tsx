import { useEffect, useRef, useState } from "react";
import { z } from "zod";
import {
  sceneRequest, webAccess, webSignInLink, type SceneAction, type SceneState, type WebAccess,
} from "../../shared/scenes";
import "./scenes.css";

function Access() {
  const [info, setInfo] = useState<WebAccess>();
  const [message, setMessage] = useState("");
  const [visible, reveal] = useState(false);
  useEffect(() => {
    void webAccess().then(setInfo, () => setMessage("Browser access unavailable."));
  }, []);
  async function copy(value: string) {
    try {
      await navigator.clipboard.writeText(value);
      setMessage("Copied.");
    } catch { setMessage("Clipboard unavailable. Select the text to copy it."); }
  }
  return <details onToggle={event => { if (!event.currentTarget.open) reveal(false); }}>
    <summary>Browser access</summary>
    {info && <>
      <p>Open the sign-in link on this computer within 90 seconds. It works once. The manual token is still available if needed.</p>
      <button onClick={() => void webSignInLink().then(copy, () => setMessage("Sign-in link unavailable."))}>
        Copy sign-in link
      </button>
      <p>The browser follows the venue and live levels. Scene recording and playback stay on the desktop.</p>
      <div><code>{info.url}</code><button onClick={() => void copy(info.url)}>Copy URL</button></div>
      <div>{visible && <code>{info.token}</code>}
        <button onClick={() => reveal(!visible)}>{visible ? "Hide" : "Reveal"} token</button>
        <button onClick={() => void copy(info.token)}>Copy token</button>
      </div>
    </>}
    <span role="status">{message}</span>
  </details>;
}

const time = (ms: number) => (ms / 1000).toFixed(2) + " s";

type Props = {
  onPhase?: (phase: string) => void;
  onUnsavedChange?: (unsaved: boolean) => void;
};

export function SceneConsole({ onPhase, onUnsavedChange }: Props) {
  const [state, setState] = useState<SceneState>();
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState("");
  const [offline, setOffline] = useState(false);
  const [selection, select] = useState<number>();
  const [offset, seek] = useState(0);
  const [loop, repeat] = useState(false);
  const generation = useRef(0);
  const phase = state?.phase === "idle" && state.armed ? "armed" : state?.phase;
  useEffect(() => {
    if (phase) onPhase?.(offline ? "unknown" : phase);
  }, [phase, offline, onPhase]);
  const unsaved = state && (state.unsaved ?? false);
  useEffect(() => {
    if (unsaved !== undefined) onUnsavedChange?.(unsaved);
  }, [unsaved, onUnsavedChange]);

  useEffect(() => {
    if (busy) return;
    const version = ++generation.current;
    let timer: number;
    async function refresh() {
      try {
        const snapshot = await sceneRequest({ op: "status" });
        if (version !== generation.current) return;
        setState(snapshot);
        setOffline(false);
      } catch {
        if (version !== generation.current) return;
        setOffline(true);
      }
      timer = window.setTimeout(refresh, 500);
    }
    void refresh();
    return () => { generation.current++; window.clearTimeout(timer); };
  }, [busy]);

  async function run(action: SceneAction) {
    if (busy) return;
    generation.current++;
    setBusy(true);
    setError("");
    try {
      setState(await sceneRequest(action));
      setOffline(false);
    } catch (cause) {
      setError(cause instanceof Error ? cause.message : String(cause));
    } finally { setBusy(false); }
  }

  const scene = state?.scenes.find(item => item.id === selection);
  const active = state?.scenes.find(item => item.id === state.activeId);
  const output = state?.armed;
  const target = output ? output.destination + " via " + output.outputInterface + " at priority " + output.priority : "disarmed";
  const idle = state?.phase === "idle" && !offline && !busy;
  const feedback = error || state?.error;
  return <section className="scene-console" aria-label="Scenes">
    <div><h2>Scenes</h2><span>{state?.unsaved ? "Unsaved scene changes" : "Saved with project"}</span></div>
    <Access />
    {offline && <p role="alert">Status unavailable. Check the connection. Output may still be active.</p>}
    {feedback && <p role="alert">{feedback}</p>}
    {state && <>
      <div className="scene-transport">
        <strong>{state.phase} {active?.name}</strong>
        <span>{time(state.positionMs)} / {time(state.durationMs)}</span>
        {state.phase === "recording" && <span>{state.received} received</span>}
        {state.phase === "playing" && <button disabled={busy} onClick={() => void run({ op: "pause" })}>Pause</button>}
        {state.phase === "paused" && <button disabled={busy || offline || !output} onClick={() => {
          if (active && output && window.confirm("Resume " + active.name + " live to " + target + "?"))
            void run({ op: "resume", id: active.id, ...output });
        }}>Resume</button>}
        <button disabled={busy || (idle && !offline)} onClick={() => void run({ op: "stop" })}>Stop</button>
      </div>
      <div><strong>Output {target}</strong>
        {output && <button disabled={busy} onClick={() => void run({ op: "disarm" })}>Disarm</button>}
      </div>
      {!output && <details>
        <summary>Configure live output</summary>
        <form onSubmit={event => {
          event.preventDefault();
          const data = new FormData(event.currentTarget);
          const destination = String(data.get("destination")).trim();
          const priority = Number(data.get("priority"));
          const outputInterface = String(data.get("outputInterface")).trim();
          const firstOctet = Number(outputInterface.split(".")[0]);
          if (!z.ipv4().safeParse(outputInterface).success || firstOctet < 1 || firstOctet > 223) {
            setError("Enter the local IPv4 address of the output adapter (not the node address).");
            return;
          }
          const parts = destination.split(".");
          if (destination !== "multicast" && (parts.length !== 4 ||
            parts.some(part => !/^(0|[1-9]\d{0,2})$/.test(part) || Number(part) > 255) ||
            Number(parts[0]) < 1 || Number(parts[0]) >= 224)) {
            setError("Enter a unicast IPv4 address or multicast.");
            return;
          }
          if (window.confirm(`Arm live sACN to ${destination} via ${outputInterface} at priority ${priority}? Only the desktop can start output.`))
            void run({ op: "arm", destination, priority, outputInterface });
        }}>
          <label>Destination<input name="destination" defaultValue="multicast" required placeholder="IPv4 or multicast" /></label>
          <label>Output interface (local IPv4)<input name="outputInterface" required placeholder="e.g. 192.168.1.20" /></label>
          <small>Enter the IP of this computer's lighting network adapter. No automatic fallback. Receive interface is separate.</small>
          <label>Priority<input type="number" name="priority" min="0" max="200" defaultValue="100" required /></label>
          <button disabled={!idle}>Arm output</button>
        </form>
      </details>}
      <p>Record at 30 fps. Session recording limit 384 MiB.</p>
      <form onSubmit={event => {
        event.preventDefault();
        const data = new FormData(event.currentTarget);
        const name = String(data.get("name")).trim();
        const first = Number(data.get("first"));
        const count = Number(data.get("count"));
        if (!name || first + count > 64000) {
          setError("Enter a scene name and keep the last universe at or below 63999.");
          return;
        }
        void run({ op: "record", name, first, count, multicast: !data.has("unicastOnly"), seconds: Number(data.get("seconds")) });
      }}>
        <label>Scene name<input name="name" required /></label>
        <label>First universe<input type="number" name="first" min="1" max="63999" defaultValue="1" required /></label>
        <label>Count<input type="number" name="count" min="1" max="512" defaultValue="300" required /></label>
        <label>Seconds<input type="number" name="seconds" min="1" max="60" defaultValue="10" required /></label>
        <label><input type="checkbox" name="unicastOnly" /> Unicast only</label>
        <button disabled={!idle}>Record</button>
      </form>
      <div>
        <label>Recorded scenes<select value={scene?.id ?? ""} onChange={event => {
          select(event.target.value ? Number(event.target.value) : undefined); seek(0);
        }}>
          <option value="">{state.scenes.length ? "Choose scene" : "No recordings"}</option>
          {state.scenes.map(item => <option value={item.id} key={item.id}>{item.name} · {time(item.durationMs)}</option>)}
        </select></label>
        {scene && <>
          <span>U{scene.first}–{scene.first + scene.count - 1} · {scene.received} received</span>
          <button disabled={!idle} onClick={() => {
            if (window.confirm("Delete " + scene.name + "?")) void run({ op: "delete", id: scene.id });
          }}>Delete</button>
        </>}
      </div>
      {scene && <div>
        <label>Start at {time(offset)}<input type="range" min="0" max={Math.max(0, scene.durationMs - 1)} value={offset}
          onChange={event => seek(Number(event.target.value))} /></label>
        <label><input type="checkbox" checked={loop} onChange={event => repeat(event.target.checked)} /> Loop</label>
        <button disabled={!idle || !output} onClick={() => {
          if (output && window.confirm(`Send live sACN to ${target}? ${scene.name}, U${scene.first}–${scene.first + scene.count - 1}, from ${time(offset)}${loop ? ", looping" : ""}.`))
            void run({ op: "play", id: scene.id, offsetMs: offset, loop, destination: output.destination, priority: output.priority, outputInterface: output.outputInterface });
        }}>Play live</button>
        {!output && <span>Arm output on the desktop to play.</span>}
      </div>}
    </>}
  </section>;
}
